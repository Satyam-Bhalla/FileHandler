import type { Readable } from "node:stream";

import type { ByteRange } from "../types/download.js";

export interface StorageProvider {
  saveChunk(
    uploadId: string,
    chunkNumber: number,
    source: Readable,
  ): Promise<void>;
  createChunkReadStream(
    uploadId: string,
    chunkNumber: number,
  ): Promise<Readable>;
  mergeChunks(
    uploadId: string,
    totalChunks: number,
    storageKey: string,
  ): Promise<string>;
  deleteChunk(uploadId: string, chunkNumber: number): Promise<void>;
  deleteUploadChunks(uploadId: string): Promise<void>;
  deleteFile(storageKey: string): Promise<void>;
  createFileReadStream(
    storageKey: string,
    range?: ByteRange,
  ): Promise<Readable>;
  fileExists(storageKey: string): Promise<boolean>;
}