import type { Logger } from "../logger/logger.interface.js";
import type { UploadChunkRepository } from "../repositories/upload-chunk.repository.js";
import type { UploadRepository } from "../repositories/upload.repository.js";
import type { StorageProvider } from "../storage/storage-provider.interface.js";

export class CleanupExpiredUploadsJob {
  constructor(
    private readonly uploadRepository: Pick<
      UploadRepository,
      "findExpired" | "updateStatus"
    >,
    private readonly uploadChunkRepository: Pick<
      UploadChunkRepository,
      "deleteByUploadId"
    >,
    private readonly storageProvider: Pick<
      StorageProvider,
      "deleteUploadChunks"
    >,
    private readonly logger: Logger,
  ) {}

  async run(): Promise<void> {
    const uploads = await this.uploadRepository.findExpired(new Date());
    this.logger.info("Expired upload cleanup started", {
      count: uploads.length,
    });

    for (const upload of uploads) {
      try {
        if (upload.status !== "EXPIRED") {
          await this.uploadRepository.updateStatus(upload.id, "EXPIRED");
        }

        await this.storageProvider.deleteUploadChunks(upload.id);
        await this.uploadChunkRepository.deleteByUploadId(upload.id);
        this.logger.info("Expired upload cleaned", { uploadId: upload.id });
      } catch (error) {
        this.logger.error("Failed to clean expired upload", {
          uploadId: upload.id,
          error,
        });
      }
    }
  }
}