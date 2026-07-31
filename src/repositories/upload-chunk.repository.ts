import type { NewUploadChunk } from "../types/upload-chunk.js";

export interface UploadChunkRepository {
  exists(uploadId: string, chunkNumber: number): Promise<boolean>;
  create(
    chunk: NewUploadChunk,
    uploadExpiresAt: Date,
  ): Promise<void>;
  findChunkNumbers(uploadId: string): Promise<number[]>;
  deleteByUploadId(uploadId: string): Promise<void>;
}