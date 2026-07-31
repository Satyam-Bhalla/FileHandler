import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rm, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import type { Logger } from "../logger/logger.interface.js";
import type { ByteRange } from "../types/download.js";
import type { StorageProvider } from "./storage-provider.interface.js";

export class LocalStorageProvider implements StorageProvider {
  private readonly uploadRoot: string;
  private readonly tempRoot: string;
  private readonly completedRoot: string;

  constructor(
    uploadRoot: string,
    private readonly logger: Logger,
  ) {
    this.uploadRoot = path.resolve(uploadRoot);
    this.tempRoot = path.join(this.uploadRoot, "temp");
    this.completedRoot = path.join(this.uploadRoot, "completed");
  }

  async saveChunk(
    uploadId: string,
    chunkNumber: number,
    source: Readable,
  ): Promise<void> {
    const chunkPath = this.getChunkPath(uploadId, chunkNumber);
    await mkdir(path.dirname(chunkPath), { recursive: true });

    try {
      await pipeline(source, createWriteStream(chunkPath));
    } catch (error) {
      await rm(chunkPath, { force: true });
      this.logger.error("Failed to save chunk", {
        uploadId,
        chunkNumber,
        error,
      });
      throw error;
    }
  }

  async createChunkReadStream(
    uploadId: string,
    chunkNumber: number,
  ): Promise<Readable> {
    const chunkPath = this.getChunkPath(uploadId, chunkNumber);
    await stat(chunkPath);
    return createReadStream(chunkPath);
  }

  async mergeChunks(
    uploadId: string,
    totalChunks: number,
    storageKey: string,
  ): Promise<string> {
    const filePath = this.getCompletedFilePath(storageKey);
    const hash = createHash("sha256");
    await mkdir(path.dirname(filePath), { recursive: true });

    try {
      await pipeline(
        Readable.from(this.readChunks(uploadId, totalChunks, hash)),
        createWriteStream(filePath),
      );
      return hash.digest("hex");
    } catch (error) {
      await rm(filePath, { force: true });
      this.logger.error("Failed to merge chunks", {
        uploadId,
        totalChunks,
        storageKey,
        error,
      });
      throw error;
    }
  }

  async deleteChunk(uploadId: string, chunkNumber: number): Promise<void> {
    await rm(this.getChunkPath(uploadId, chunkNumber), { force: true });
  }

  async deleteUploadChunks(uploadId: string): Promise<void> {
    await rm(this.getUploadTempPath(uploadId), {
      recursive: true,
      force: true,
    });
  }

  async deleteFile(storageKey: string): Promise<void> {
    await rm(this.getCompletedFilePath(storageKey), { force: true });
  }

  async createFileReadStream(
    storageKey: string,
    range?: ByteRange,
  ): Promise<Readable> {
    const filePath = this.getCompletedFilePath(storageKey);
    await stat(filePath);
    return createReadStream(filePath, range);
  }

  async fileExists(storageKey: string): Promise<boolean> {
    try {
      const file = await stat(this.getCompletedFilePath(storageKey));
      return file.isFile();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return false;
      }

      this.logger.error("Failed to inspect completed file", {
        storageKey,
        error,
      });
      throw error;
    }
  }

  private async *readChunks(
    uploadId: string,
    totalChunks: number,
    hash: ReturnType<typeof createHash>,
  ): AsyncGenerator<Buffer> {
    for (let chunkNumber = 0; chunkNumber < totalChunks; chunkNumber += 1) {
      const stream = createReadStream(
        this.getChunkPath(uploadId, chunkNumber),
      );

      for await (const chunk of stream) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        hash.update(buffer);
        yield buffer;
      }
    }
  }

  private getUploadTempPath(uploadId: string): string {
    return this.resolveChild(this.tempRoot, uploadId);
  }

  private getChunkPath(uploadId: string, chunkNumber: number): string {
    return path.join(
      this.getUploadTempPath(uploadId),
      `chunk_${chunkNumber}`,
    );
  }

  private getCompletedFilePath(storageKey: string): string {
    const filePath = this.resolveChild(this.uploadRoot, storageKey);
    this.assertChild(this.completedRoot, filePath);
    return filePath;
  }

  private resolveChild(root: string, childPath: string): string {
    const resolvedPath = path.resolve(root, childPath);
    this.assertChild(root, resolvedPath);
    return resolvedPath;
  }

  private assertChild(root: string, target: string): void {
    const relativePath = path.relative(root, target);

    if (
      relativePath === "" ||
      relativePath === ".." ||
      relativePath.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relativePath)
    ) {
      throw new Error("Storage path must remain inside its configured root.");
    }
  }
}