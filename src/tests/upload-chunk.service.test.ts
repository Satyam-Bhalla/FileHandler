import { createHash } from "node:crypto";
import { Readable } from "node:stream";

import type { UploadChunkRepository } from "../repositories/upload-chunk.repository.js";
import type { UploadRepository } from "../repositories/upload.repository.js";
import { SignedUrlService } from "../services/signed-url.service.js";
import { UploadChunkService } from "../services/upload-chunk.service.js";
import type { NewUploadChunk } from "../types/upload-chunk.js";
import type { NewUpload, Upload } from "../types/upload.js";
import { testLogger } from "./test-logger.js";

const upload: Upload = {
  id: "upload-1",
  originalFileName: "sample.txt",
  storedFileName: "stored-file",
  mimeType: "text/plain",
  fileSize: 8,
  chunkSize: 5,
  totalChunks: 2,
  uploadedChunks: 0,
  status: "CREATED",
  lastActivityAt: new Date(),
  expiresAt: new Date(),
  fileHash: null,
  storageKey: null,
  completedAt: null,
};

class TestUploadRepository
  implements Pick<UploadRepository, "create" | "findById">
{
  constructor(private readonly upload: Upload | null = null) {}

  async create(_upload: NewUpload): Promise<void> {}

  async findById(_uploadId: string): Promise<Upload | null> {
    return this.upload;
  }
}

class TestUploadChunkRepository
  implements Pick<UploadChunkRepository, "exists" | "create">
{
  existing = false;
  createdChunk: NewUploadChunk | undefined;

  async exists(_uploadId: string, _chunkNumber: number): Promise<boolean> {
    return this.existing;
  }

  async create(chunk: NewUploadChunk, _uploadExpiresAt: Date): Promise<void> {
    this.createdChunk = chunk;
  }
}

class TestChunkStorage {
  content = Buffer.alloc(0);
  deleted = false;

  async saveChunk(
    _uploadId: string,
    _chunkNumber: number,
    source: Readable,
  ): Promise<void> {
    const chunks: Buffer[] = [];
    for await (const chunk of source) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    this.content = Buffer.concat(chunks);
  }

  async deleteChunk(
    _uploadId: string,
    _chunkNumber: number,
  ): Promise<void> {
    this.deleted = true;
  }
}

function createService(
  selectedUpload: Upload = upload,
  chunks = new TestUploadChunkRepository(),
  storage = new TestChunkStorage(),
): UploadChunkService {
  return new UploadChunkService(
    new TestUploadRepository(selectedUpload),
    chunks,
    storage,
    new SignedUrlService("test-secret", 60, testLogger, () => 1_000_000),
    3600,
    testLogger,
  );
}

function createInput(content: string, chunkNumber = 0) {
  const signer = new SignedUrlService(
    "test-secret",
    60,
    testLogger,
    () => 1_000_000,
  );
  const signedAccess = signer.createUploadChunkSignature(
    "upload-1",
    chunkNumber,
  );

  return {
    uploadId: "upload-1",
    chunkNumber,
    expectedHash: createHash("sha256").update(content).digest("hex"),
    expires: signedAccess.expires,
    signature: signedAccess.signature,
    source: Readable.from(content),
  };
}

describe("UploadChunkService", () => {
  it("creates signed URLs for requested chunks", async () => {
    const service = createService();

    const urls = await service.createSignedUrls("upload-1", [0, 1]);
    const url = new URL(urls[1]?.url ?? "", "http://localhost");

    expect(urls.map(({ chunkNumber }) => chunkNumber)).toEqual([0, 1]);
    expect(url.pathname).toBe("/api/uploads/upload-1/chunks/1");
    expect(() =>
      new SignedUrlService(
        "test-secret",
        60,
        testLogger,
        () => 1_000_000,
      ).verifyUploadChunkSignature(
        "upload-1",
        1,
        Number(url.searchParams.get("expires")),
        url.searchParams.get("signature") ?? "",
      ),
    ).not.toThrow();
  });

  it("streams and records a valid chunk", async () => {
    const chunks = new TestUploadChunkRepository();
    const storage = new TestChunkStorage();
    const service = createService(upload, chunks, storage);

    await service.uploadChunk(createInput("12345"));

    expect(storage.content.toString()).toBe("12345");
    expect(chunks.createdChunk).toMatchObject({
      uploadId: "upload-1",
      chunkNumber: 0,
      chunkSize: 5,
    });
  });

  it("accepts the smaller final chunk", async () => {
    const chunks = new TestUploadChunkRepository();
    const service = createService(upload, chunks);

    await service.uploadChunk(createInput("678", 1));

    expect(chunks.createdChunk?.chunkSize).toBe(3);
  });

  it("deletes a chunk when its hash does not match", async () => {
    const storage = new TestChunkStorage();
    const service = createService(upload, undefined, storage);
    const input = createInput("12345");
    input.expectedHash = "a".repeat(64);

    await expect(service.uploadChunk(input)).rejects.toMatchObject({
      code: "CHUNK_HASH_MISMATCH",
    });
    expect(storage.deleted).toBe(true);
  });

  it("rejects a duplicate before reading the body", async () => {
    const chunks = new TestUploadChunkRepository();
    chunks.existing = true;
    const storage = new TestChunkStorage();
    const service = createService(upload, chunks, storage);

    await expect(service.uploadChunk(createInput("12345"))).rejects.toMatchObject(
      { code: "CHUNK_ALREADY_EXISTS" },
    );
    expect(storage.content).toHaveLength(0);
  });
});