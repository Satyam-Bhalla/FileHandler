import { timingSafeEqual } from "node:crypto";

import { v7 as uuidv7 } from "uuid";

import type { Logger } from "../logger/logger.interface.js";
import type { UploadChunkRepository } from "../repositories/upload-chunk.repository.js";
import type { UploadRepository } from "../repositories/upload.repository.js";
import { ServiceError } from "../shared/service-error.js";
import type { StorageProvider } from "../storage/storage-provider.interface.js";
import type {
  CreateUploadInput,
  CreateUploadResult,
  NewUpload,
  Upload,
  UploadStatusResult,
} from "../types/upload.js";

interface UploadSettings {
  chunkSize: number;
  maxFileSize: number;
  uploadExpirationSeconds: number;
}

export class UploadService {
  constructor(
    private readonly uploadRepository: Pick<
      UploadRepository,
      | "create"
      | "findById"
      | "transitionStatus"
      | "updateStatus"
      | "completeUpload"
    >,
    private readonly uploadChunkRepository: Pick<
      UploadChunkRepository,
      "findChunkNumbers" | "deleteByUploadId"
    >,
    private readonly storageProvider: Pick<
      StorageProvider,
      "mergeChunks" | "deleteUploadChunks" | "deleteFile"
    >,
    private readonly settings: UploadSettings,
    private readonly logger: Logger,
  ) {}

  async createUpload(input: CreateUploadInput): Promise<CreateUploadResult> {
    if (input.fileSize > this.settings.maxFileSize) {
      this.logger.warn("Upload rejected because the file is too large", {
        fileSize: input.fileSize,
      });
      throw new ServiceError(
        "VALIDATION_FAILED",
        `File size cannot exceed ${this.settings.maxFileSize} bytes.`,
      );
    }

    const uploadId = uuidv7();
    const now = new Date();
    const upload: NewUpload = {
      id: uploadId,
      originalFileName: input.fileName,
      storedFileName: uploadId,
      mimeType: input.mimeType,
      fileSize: input.fileSize,
      chunkSize: this.settings.chunkSize,
      totalChunks: Math.ceil(input.fileSize / this.settings.chunkSize),
      uploadedChunks: 0,
      status: "CREATED",
      lastActivityAt: now,
      expiresAt: new Date(
        now.getTime() + this.settings.uploadExpirationSeconds * 1000,
      ),
    };

    await this.uploadRepository.create(upload);

    this.logger.info("Upload session created", {
      uploadId: upload.id,
      fileSize: upload.fileSize,
      totalChunks: upload.totalChunks,
    });

    return {
      uploadId: upload.id,
      chunkSize: upload.chunkSize,
      totalChunks: upload.totalChunks,
      status: upload.status,
    };
  }

  async getUploadStatus(uploadId: string): Promise<UploadStatusResult> {
    const upload = await this.getUpload(uploadId);
    const uploadedChunkNumbers =
      await this.uploadChunkRepository.findChunkNumbers(uploadId);

    return {
      uploadId,
      status: upload.status,
      uploadedChunks: upload.uploadedChunks,
      totalChunks: upload.totalChunks,
      uploadedChunkNumbers,
    };
  }

  async completeUpload(
    uploadId: string,
    expectedHash: string,
  ): Promise<{ status: "COMPLETED"; message: string }> {
    if (!/^[a-f0-9]{64}$/i.test(expectedHash)) {
      throw new ServiceError("VALIDATION_FAILED", "File hash is invalid.");
    }

    const upload = await this.getUpload(uploadId);
    if (upload.status !== "UPLOADING") {
      throw new ServiceError(
        "INVALID_UPLOAD_STATE",
        "Upload cannot be completed in its current state.",
      );
    }

    const chunkNumbers =
      await this.uploadChunkRepository.findChunkNumbers(uploadId);
    if (!this.hasEveryChunk(upload, chunkNumbers)) {
      throw new ServiceError(
        "INVALID_UPLOAD_STATE",
        "All chunks must be uploaded before completion.",
      );
    }

    const claimed = await this.uploadRepository.transitionStatus(
      uploadId,
      ["UPLOADING"],
      "VERIFYING",
    );
    if (!claimed) {
      throw new ServiceError(
        "INVALID_UPLOAD_STATE",
        "Upload completion is already in progress.",
      );
    }

    const storageKey = `completed/${upload.storedFileName}`;

    try {
      const actualHash = await this.storageProvider.mergeChunks(
        uploadId,
        upload.totalChunks,
        storageKey,
      );

      if (!this.hashesMatch(actualHash, expectedHash)) {
        throw new ServiceError(
          "FILE_HASH_MISMATCH",
          "Completed file hash does not match its content.",
        );
      }

      const completedAt = new Date();
      const completed = await this.uploadRepository.completeUpload(
        uploadId,
        actualHash,
        storageKey,
        completedAt,
      );
      if (!completed) {
        throw new ServiceError(
          "INVALID_UPLOAD_STATE",
          "Upload completion could not be saved.",
        );
      }

      await this.cleanupChunks(uploadId);
      this.logger.info("Upload completed successfully", { uploadId });

      return {
        status: "COMPLETED",
        message: "Upload completed successfully",
      };
    } catch (error) {
      await this.deleteCompletedFile(storageKey);
      await this.uploadRepository.updateStatus(uploadId, "FAILED");
      this.logger.error("Upload completion failed", { uploadId, error });
      throw error;
    }
  }

  async cancelUpload(uploadId: string): Promise<{ status: "CANCELLED" }> {
    const upload = await this.getUpload(uploadId);
    if (upload.status !== "CREATED" && upload.status !== "UPLOADING") {
      throw new ServiceError(
        "INVALID_UPLOAD_STATE",
        "Upload cannot be cancelled in its current state.",
      );
    }

    const cancelled = await this.uploadRepository.transitionStatus(
      uploadId,
      ["CREATED", "UPLOADING"],
      "CANCELLED",
    );
    if (!cancelled) {
      throw new ServiceError(
        "INVALID_UPLOAD_STATE",
        "Upload could not be cancelled.",
      );
    }

    await this.cleanupChunks(uploadId);
    this.logger.info("Upload cancelled", { uploadId });
    return { status: "CANCELLED" };
  }

  private async getUpload(uploadId: string): Promise<Upload> {
    const upload = await this.uploadRepository.findById(uploadId);
    if (!upload) {
      throw new ServiceError("UPLOAD_NOT_FOUND", "Upload does not exist.");
    }

    return upload;
  }

  private hasEveryChunk(upload: Upload, chunkNumbers: number[]): boolean {
    return (
      chunkNumbers.length === upload.totalChunks &&
      chunkNumbers.every((chunkNumber, index) => chunkNumber === index)
    );
  }

  private hashesMatch(actualHash: string, expectedHash: string): boolean {
    return timingSafeEqual(
      Buffer.from(actualHash, "hex"),
      Buffer.from(expectedHash, "hex"),
    );
  }

  private async cleanupChunks(uploadId: string): Promise<void> {
    try {
      await this.storageProvider.deleteUploadChunks(uploadId);
      await this.uploadChunkRepository.deleteByUploadId(uploadId);
    } catch (error) {
      this.logger.warn("Upload chunk cleanup will be retried by a job", {
        uploadId,
        error,
      });
    }
  }

  private async deleteCompletedFile(storageKey: string): Promise<void> {
    try {
      await this.storageProvider.deleteFile(storageKey);
    } catch (error) {
      this.logger.error("Failed to delete incomplete merged file", {
        storageKey,
        error,
      });
    }
  }
}