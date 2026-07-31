import type { Logger } from "../logger/logger.interface.js";
import type { UploadChunkRepository } from "../repositories/upload-chunk.repository.js";
import type { UploadRepository } from "../repositories/upload.repository.js";
import type { StorageProvider } from "../storage/storage-provider.interface.js";

export class CleanupCancelledUploadsJob {
  constructor(
    private readonly uploadRepository: Pick<
      UploadRepository,
      "findByStatus"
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
    const uploads = await this.uploadRepository.findByStatus("CANCELLED");
    this.logger.info("Cancelled upload cleanup started", {
      count: uploads.length,
    });

    for (const upload of uploads) {
      try {
        await this.storageProvider.deleteUploadChunks(upload.id);
        await this.uploadChunkRepository.deleteByUploadId(upload.id);
        this.logger.info("Cancelled upload cleaned", { uploadId: upload.id });
      } catch (error) {
        this.logger.error("Failed to clean cancelled upload", {
          uploadId: upload.id,
          error,
        });
      }
    }
  }
}