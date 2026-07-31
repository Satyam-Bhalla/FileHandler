import { createHash, timingSafeEqual } from "node:crypto";
import { Readable } from "node:stream";

import { v7 as uuidv7 } from "uuid";

import type { Logger } from "../logger/logger.interface.js";
import type { UploadChunkRepository } from "../repositories/upload-chunk.repository.js";
import type { UploadRepository } from "../repositories/upload.repository.js";
import { ServiceError } from "../shared/service-error.js";
import type { StorageProvider } from "../storage/storage-provider.interface.js";
import type { Upload } from "../types/upload.js";
import type { SignedUrlService } from "./signed-url.service.js";

interface UploadChunkInput {
  uploadId: string;
  chunkNumber: number;
  expectedHash: string;
  expires: number;
  signature: string;
  source: Readable;
}

interface SignedChunkUrl {
  chunkNumber: number;
  url: string;
}

export class UploadChunkService {
  constructor(
    private readonly uploadRepository: Pick<UploadRepository, "findById">,
    private readonly uploadChunkRepository: Pick<
      UploadChunkRepository,
      "exists" | "create"
    >,
    private readonly storageProvider: Pick<
      StorageProvider,
      "saveChunk" | "deleteChunk"
    >,
    private readonly signedUrlService: SignedUrlService,
    private readonly uploadExpirationSeconds: number,
    private readonly logger: Logger,
  ) {}

  async createSignedUrls(
    uploadId: string,
    chunkNumbers: number[],
  ): Promise<SignedChunkUrl[]> {
    const upload = await this.getUpload(uploadId);

    const urls = chunkNumbers.map((chunkNumber) => {
      this.validateChunkNumber(upload, chunkNumber);
      const signedAccess =
        this.signedUrlService.createUploadChunkSignature(
          uploadId,
          chunkNumber,
        );
      const query = new URLSearchParams({
        expires: String(signedAccess.expires),
        signature: signedAccess.signature,
      });

      return {
        chunkNumber,
        url: `/api/uploads/${encodeURIComponent(uploadId)}/chunks/${chunkNumber}?${query.toString()}`,
      };
    });

    this.logger.info("Signed chunk URLs created", {
      uploadId,
      count: urls.length,
    });
    return urls;
  }

  async uploadChunk(input: UploadChunkInput): Promise<void> {
    this.signedUrlService.verifyUploadChunkSignature(
      input.uploadId,
      input.chunkNumber,
      input.expires,
      input.signature,
    );

    if (!/^[a-f0-9]{64}$/i.test(input.expectedHash)) {
      throw new ServiceError("VALIDATION_FAILED", "Chunk hash is invalid.");
    }

    const upload = await this.getUpload(input.uploadId);
    this.validateChunkNumber(upload, input.chunkNumber);

    if (
      await this.uploadChunkRepository.exists(
        input.uploadId,
        input.chunkNumber,
      )
    ) {
      throw new ServiceError(
        "CHUNK_ALREADY_EXISTS",
        "Chunk has already been uploaded.",
      );
    }

    const hash = createHash("sha256");
    let chunkSize = 0;
    const source = Readable.from(
      (async function* () {
        for await (const data of input.source) {
          const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data);
          chunkSize += buffer.length;
          hash.update(buffer);
          yield buffer;
        }
      })(),
    );

    try {
      await this.storageProvider.saveChunk(
        input.uploadId,
        input.chunkNumber,
        source,
      );

      const expectedSize = this.getExpectedChunkSize(upload, input.chunkNumber);
      if (chunkSize !== expectedSize) {
        throw new ServiceError(
          "VALIDATION_FAILED",
          `Chunk size must be ${expectedSize} bytes.`,
        );
      }

      const actualHash = hash.digest("hex");
      if (!this.hashesMatch(actualHash, input.expectedHash)) {
        throw new ServiceError(
          "CHUNK_HASH_MISMATCH",
          "Chunk hash does not match its content.",
        );
      }

      const uploadedAt = new Date();
      await this.uploadChunkRepository.create(
        {
          id: uuidv7(),
          uploadId: input.uploadId,
          chunkNumber: input.chunkNumber,
          chunkHash: actualHash,
          chunkSize,
          uploadedAt,
        },
        new Date(
          uploadedAt.getTime() + this.uploadExpirationSeconds * 1000,
        ),
      );

      this.logger.info("Chunk uploaded successfully", {
        uploadId: input.uploadId,
        chunkNumber: input.chunkNumber,
        chunkSize,
      });
    } catch (error) {
      await this.storageProvider.deleteChunk(
        input.uploadId,
        input.chunkNumber,
      );
      this.logger.warn("Chunk upload failed", {
        uploadId: input.uploadId,
        chunkNumber: input.chunkNumber,
        error,
      });
      throw error;
    }
  }

  private async getUpload(uploadId: string): Promise<Upload> {
    const upload = await this.uploadRepository.findById(uploadId);

    if (!upload) {
      throw new ServiceError("UPLOAD_NOT_FOUND", "Upload does not exist.");
    }

    if (upload.status !== "CREATED" && upload.status !== "UPLOADING") {
      throw new ServiceError(
        "INVALID_UPLOAD_STATE",
        "Upload does not accept chunks in its current state.",
      );
    }

    return upload;
  }

  private validateChunkNumber(upload: Upload, chunkNumber: number): void {
    if (
      !Number.isInteger(chunkNumber) ||
      chunkNumber < 0 ||
      chunkNumber >= upload.totalChunks
    ) {
      throw new ServiceError("VALIDATION_FAILED", "Chunk number is invalid.");
    }
  }

  private getExpectedChunkSize(upload: Upload, chunkNumber: number): number {
    if (chunkNumber < upload.totalChunks - 1) {
      return upload.chunkSize;
    }

    return upload.fileSize - upload.chunkSize * (upload.totalChunks - 1);
  }

  private hashesMatch(actualHash: string, expectedHash: string): boolean {
    return timingSafeEqual(
      Buffer.from(actualHash, "hex"),
      Buffer.from(expectedHash, "hex"),
    );
  }
}