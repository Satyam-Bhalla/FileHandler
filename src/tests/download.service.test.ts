import { Readable } from "node:stream";

import type { UploadRepository } from "../repositories/upload.repository.js";
import { DownloadService } from "../services/download.service.js";
import { SignedUrlService } from "../services/signed-url.service.js";
import type { StorageProvider } from "../storage/storage-provider.interface.js";
import type { ByteRange } from "../types/download.js";
import type { NewUpload, Upload } from "../types/upload.js";
import { testLogger } from "./test-logger.js";

const completedUpload: Upload = {
  id: "upload-1",
  originalFileName: "sample.txt",
  storedFileName: "stored-file",
  mimeType: "text/plain",
  fileSize: 10,
  chunkSize: 5,
  totalChunks: 2,
  uploadedChunks: 2,
  status: "COMPLETED",
  lastActivityAt: new Date("2026-07-31T10:00:00Z"),
  expiresAt: new Date("2026-08-01T10:00:00Z"),
  fileHash: "a".repeat(64),
  storageKey: "completed/stored-file",
  completedAt: new Date("2026-07-31T10:05:00Z"),
};

class TestUploadRepository
  implements Pick<UploadRepository, "create" | "findById">
{
  constructor(private readonly upload: Upload | null) {}

  async create(_upload: NewUpload): Promise<void> {}

  async findById(_uploadId: string): Promise<Upload | null> {
    return this.upload;
  }
}

class TestStorageProvider implements StorageProvider {
  constructor(private readonly exists = true) {}

  requestedRange: ByteRange | undefined;

  async saveChunk(
    _uploadId: string,
    _chunkNumber: number,
    _source: Readable,
  ): Promise<void> {}

  async createChunkReadStream(
    _uploadId: string,
    _chunkNumber: number,
  ): Promise<Readable> {
    return Readable.from("");
  }

  async mergeChunks(
    _uploadId: string,
    _totalChunks: number,
    _storageKey: string,
  ): Promise<string> {
    return "a".repeat(64);
  }

  async deleteChunk(
    _uploadId: string,
    _chunkNumber: number,
  ): Promise<void> {}

  async deleteUploadChunks(_uploadId: string): Promise<void> {}

  async deleteFile(_storageKey: string): Promise<void> {}

  async createFileReadStream(
    _storageKey: string,
    range?: ByteRange,
  ): Promise<Readable> {
    this.requestedRange = range;
    return Readable.from("file data");
  }

  async fileExists(_storageKey: string): Promise<boolean> {
    return this.exists;
  }
}

function createService(
  upload: Upload | null = completedUpload,
  storage = new TestStorageProvider(),
): DownloadService {
  return new DownloadService(
    new TestUploadRepository(upload),
    storage,
    new SignedUrlService("test-secret", 60, testLogger, () => 1_000_000),
    testLogger,
  );
}

describe("DownloadService", () => {
  it("creates a signed download URL for a completed upload", async () => {
    const service = createService();
    const result = await service.createDownloadUrl("upload-1");
    const url = new URL(result.url, "http://localhost");
    const expires = Number(url.searchParams.get("expires"));
    const signature = url.searchParams.get("signature") ?? "";

    expect(url.pathname).toBe("/api/download/upload-1");
    expect(() =>
      service.verifyDownloadAccess("upload-1", expires, signature),
    ).not.toThrow();
  });

  it("returns file metadata and a requested byte range", async () => {
    const storage = new TestStorageProvider();
    const service = createService(completedUpload, storage);
    const range = { start: 2, end: 5 };

    const result = await service.getFile("upload-1", range);

    expect(result).toMatchObject({
      fileName: "sample.txt",
      fileSize: 10,
      selectedByteCount: 4,
      range,
    });
    expect(storage.requestedRange).toEqual(range);
  });

  it("rejects an upload that is not completed", async () => {
    const service = createService({
      ...completedUpload,
      status: "UPLOADING",
    });

    await expect(service.createDownloadUrl("upload-1")).rejects.toMatchObject({
      code: "INVALID_UPLOAD_STATE",
    });
  });

  it("rejects a missing completed file", async () => {
    const service = createService(completedUpload, new TestStorageProvider(false));

    await expect(service.getFile("upload-1")).rejects.toMatchObject({
      code: "FILE_NOT_FOUND",
    });
  });

  it("rejects a byte range outside the file", async () => {
    const service = createService();

    await expect(
      service.getFile("upload-1", { start: 5, end: 10 }),
    ).rejects.toMatchObject({ code: "RANGE_NOT_SATISFIABLE" });
  });
});