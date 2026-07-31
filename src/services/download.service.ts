import type { Logger } from "../logger/logger.interface.js";
import type { UploadRepository } from "../repositories/upload.repository.js";
import { ServiceError } from "../shared/service-error.js";
import type { StorageProvider } from "../storage/storage-provider.interface.js";
import type { ByteRange, DownloadFile } from "../types/download.js";
import type { Upload } from "../types/upload.js";
import type { SignedUrlService } from "./signed-url.service.js";

export class DownloadService {
  constructor(
    private readonly uploadRepository: Pick<UploadRepository, "findById">,
    private readonly storageProvider: StorageProvider,
    private readonly signedUrlService: SignedUrlService,
    private readonly logger: Logger,
  ) {}

  async createDownloadUrl(uploadId: string): Promise<{ url: string }> {
    await this.getCompletedUpload(uploadId);
    const signedAccess = this.signedUrlService.createDownloadSignature(uploadId);
    const query = new URLSearchParams({
      expires: String(signedAccess.expires),
      signature: signedAccess.signature,
    });

    const result = {
      url: `/api/download/${encodeURIComponent(uploadId)}?${query.toString()}`,
    };

    this.logger.info("Download URL created", { uploadId });
    return result;
  }

  verifyDownloadAccess(
    uploadId: string,
    expires: number,
    signature: string,
  ): void {
    this.signedUrlService.verifyDownloadSignature(
      uploadId,
      expires,
      signature,
    );
    this.logger.debug("Download access verified", { uploadId });
  }

  async getFile(
    uploadId: string,
    range: ByteRange | null = null,
  ): Promise<DownloadFile> {
    const upload = await this.getCompletedUpload(uploadId);

    if (!upload.storageKey || !upload.fileHash || !upload.completedAt) {
      throw new ServiceError("FILE_NOT_FOUND", "Completed file does not exist.");
    }

    if (range && !this.isValidRange(range, upload.fileSize)) {
      throw new ServiceError(
        "RANGE_NOT_SATISFIABLE",
        "Requested byte range is not satisfiable.",
      );
    }

    if (!(await this.storageProvider.fileExists(upload.storageKey))) {
      throw new ServiceError("FILE_NOT_FOUND", "Completed file does not exist.");
    }

    const stream = await this.storageProvider.createFileReadStream(
      upload.storageKey,
      range ?? undefined,
    );

    this.logger.info("Download stream opened", {
      uploadId,
      rangeStart: range?.start,
      rangeEnd: range?.end,
    });

    return {
      stream,
      fileName: upload.originalFileName,
      mimeType: upload.mimeType,
      fileSize: upload.fileSize,
      selectedByteCount: range
        ? range.end - range.start + 1
        : upload.fileSize,
      fileHash: upload.fileHash,
      completedAt: upload.completedAt,
      range,
    };
  }

  private async getCompletedUpload(uploadId: string): Promise<Upload> {
    const upload = await this.uploadRepository.findById(uploadId);

    if (!upload) {
      throw new ServiceError("UPLOAD_NOT_FOUND", "Upload does not exist.");
    }

    if (upload.status !== "COMPLETED") {
      throw new ServiceError(
        "INVALID_UPLOAD_STATE",
        "Upload is not available for download.",
      );
    }

    return upload;
  }

  private isValidRange(range: ByteRange, fileSize: number): boolean {
    return (
      Number.isInteger(range.start) &&
      Number.isInteger(range.end) &&
      range.start >= 0 &&
      range.end >= range.start &&
      range.end < fileSize
    );
  }
}