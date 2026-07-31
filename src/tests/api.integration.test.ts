import { createHash } from "node:crypto";
import { Readable } from "node:stream";

import request from "supertest";

import { createApplication } from "../application.js";
import type { UploadChunkRepository } from "../repositories/upload-chunk.repository.js";
import type { UploadRepository } from "../repositories/upload.repository.js";
import { DownloadService } from "../services/download.service.js";
import { SignedUrlService } from "../services/signed-url.service.js";
import { UploadChunkService } from "../services/upload-chunk.service.js";
import { UploadService } from "../services/upload.service.js";
import type { StorageProvider } from "../storage/storage-provider.interface.js";
import type { NewUploadChunk } from "../types/upload-chunk.js";
import type { ByteRange } from "../types/download.js";
import type {
  NewUpload,
  Upload,
  UploadStatus,
} from "../types/upload.js";
import { testLogger } from "./test-logger.js";

class MemoryUploadRepository implements UploadRepository {
  readonly uploads = new Map<string, Upload>();

  async create(upload: NewUpload): Promise<void> {
    this.uploads.set(upload.id, {
      ...upload,
      fileHash: null,
      storageKey: null,
      completedAt: null,
    });
  }

  async findById(uploadId: string): Promise<Upload | null> {
    return this.uploads.get(uploadId) ?? null;
  }

  async findExpired(before: Date): Promise<Upload[]> {
    return [...this.uploads.values()].filter(
      ({ expiresAt }) => expiresAt <= before,
    );
  }

  async findByStatus(status: UploadStatus): Promise<Upload[]> {
    return [...this.uploads.values()].filter(
      (upload) => upload.status === status,
    );
  }

  async updateStatus(uploadId: string, status: UploadStatus): Promise<void> {
    const upload = this.uploads.get(uploadId);
    if (upload) upload.status = status;
  }

  async transitionStatus(
    uploadId: string,
    from: UploadStatus[],
    to: UploadStatus,
  ): Promise<boolean> {
    const upload = this.uploads.get(uploadId);
    if (!upload || !from.includes(upload.status)) return false;
    upload.status = to;
    return true;
  }

  async completeUpload(
    uploadId: string,
    fileHash: string,
    storageKey: string,
    completedAt: Date,
  ): Promise<boolean> {
    const upload = this.uploads.get(uploadId);
    if (!upload || upload.status !== "VERIFYING") return false;
    Object.assign(upload, {
      status: "COMPLETED" as const,
      fileHash,
      storageKey,
      completedAt,
    });
    return true;
  }
}

class MemoryChunkRepository implements UploadChunkRepository {
  private readonly chunks = new Map<string, NewUploadChunk>();

  constructor(private readonly uploads: MemoryUploadRepository) {}

  async exists(uploadId: string, chunkNumber: number): Promise<boolean> {
    return this.chunks.has(`${uploadId}:${chunkNumber}`);
  }

  async create(chunk: NewUploadChunk, uploadExpiresAt: Date): Promise<void> {
    this.chunks.set(`${chunk.uploadId}:${chunk.chunkNumber}`, chunk);
    const upload = this.uploads.uploads.get(chunk.uploadId);
    if (upload) {
      upload.uploadedChunks += 1;
      upload.status = "UPLOADING";
      upload.lastActivityAt = chunk.uploadedAt;
      upload.expiresAt = uploadExpiresAt;
    }
  }

  async findChunkNumbers(uploadId: string): Promise<number[]> {
    return [...this.chunks.values()]
      .filter((chunk) => chunk.uploadId === uploadId)
      .map((chunk) => chunk.chunkNumber)
      .sort((left, right) => left - right);
  }

  async deleteByUploadId(uploadId: string): Promise<void> {
    for (const [key, chunk] of this.chunks) {
      if (chunk.uploadId === uploadId) this.chunks.delete(key);
    }
  }
}

class MemoryStorageProvider implements StorageProvider {
  private readonly chunks = new Map<string, Buffer>();
  private readonly files = new Map<string, Buffer>();

  async saveChunk(
    uploadId: string,
    chunkNumber: number,
    source: Readable,
  ): Promise<void> {
    this.chunks.set(
      `${uploadId}:${chunkNumber}`,
      await this.readStream(source),
    );
  }

  async createChunkReadStream(
    uploadId: string,
    chunkNumber: number,
  ): Promise<Readable> {
    return Readable.from(this.chunks.get(`${uploadId}:${chunkNumber}`) ?? "");
  }

  async mergeChunks(
    uploadId: string,
    totalChunks: number,
    storageKey: string,
  ): Promise<string> {
    const content = Buffer.concat(
      Array.from({ length: totalChunks }, (_, chunkNumber) =>
        this.chunks.get(`${uploadId}:${chunkNumber}`),
      ).filter((chunk): chunk is Buffer => chunk !== undefined),
    );
    this.files.set(storageKey, content);
    return createHash("sha256").update(content).digest("hex");
  }

  async deleteChunk(uploadId: string, chunkNumber: number): Promise<void> {
    this.chunks.delete(`${uploadId}:${chunkNumber}`);
  }

  async deleteUploadChunks(uploadId: string): Promise<void> {
    for (const key of this.chunks.keys()) {
      if (key.startsWith(`${uploadId}:`)) this.chunks.delete(key);
    }
  }

  async deleteFile(storageKey: string): Promise<void> {
    this.files.delete(storageKey);
  }

  async createFileReadStream(
    storageKey: string,
    range?: ByteRange,
  ): Promise<Readable> {
    const file = this.files.get(storageKey) ?? Buffer.alloc(0);
    return Readable.from(
      range ? file.subarray(range.start, range.end + 1) : file,
    );
  }

  async fileExists(storageKey: string): Promise<boolean> {
    return this.files.has(storageKey);
  }

  private async readStream(stream: Readable): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }
}

function sha256(content: Buffer | string): string {
  return createHash("sha256").update(content).digest("hex");
}

function createTestApplication() {
  const uploads = new MemoryUploadRepository();
  const chunks = new MemoryChunkRepository(uploads);
  const storage = new MemoryStorageProvider();
  const signer = new SignedUrlService("test-secret", 60, testLogger);
  const uploadService = new UploadService(
    uploads,
    chunks,
    storage,
    {
      chunkSize: 5,
      maxFileSize: 100,
      uploadExpirationSeconds: 3600,
    },
    testLogger,
  );
  const uploadChunkService = new UploadChunkService(
    uploads,
    chunks,
    storage,
    signer,
    3600,
    testLogger,
  );
  const downloadService = new DownloadService(
    uploads,
    storage,
    signer,
    testLogger,
  );

  return createApplication({
    uploadService,
    uploadChunkService,
    downloadService,
    logger: testLogger,
  });
}

describe("file storage API", () => {
  it("uploads, completes, and downloads a file", async () => {
    const app = createTestApplication();
    const content = Buffer.from("12345678");
    const createResponse = await request(app).post("/api/uploads").send({
      fileName: "sample.txt",
      fileSize: content.length,
      mimeType: "text/plain",
    });
    expect(createResponse.status).toBe(201);
    const uploadId = createResponse.body.uploadId as string;

    const initialStatus = await request(app).get(`/api/uploads/${uploadId}`);
    expect(initialStatus.body.status).toBe("CREATED");

    const urlsResponse = await request(app)
      .post(`/api/uploads/${uploadId}/signed-urls`)
      .send({ chunkNumbers: [0, 1] });
    expect(urlsResponse.status).toBe(200);

    for (const entry of urlsResponse.body.urls as Array<{
      chunkNumber: number;
      url: string;
    }>) {
      const chunk =
        entry.chunkNumber === 0 ? content.subarray(0, 5) : content.subarray(5);
      const uploadResponse = await request(app)
        .put(entry.url)
        .set("content-type", "application/octet-stream")
        .set("x-chunk-hash", sha256(chunk))
        .send(chunk);
      expect(uploadResponse.status).toBe(200);
    }

    const uploadingStatus = await request(app).get(`/api/uploads/${uploadId}`);
    expect(uploadingStatus.body).toMatchObject({
      status: "UPLOADING",
      uploadedChunks: 2,
      uploadedChunkNumbers: [0, 1],
    });

    const completion = await request(app)
      .post(`/api/uploads/${uploadId}/complete`)
      .send({ fileHash: sha256(content) });
    expect(completion.status).toBe(200);
    expect(completion.body.status).toBe("COMPLETED");

    const urlResponse = await request(app).get(
      `/api/uploads/${uploadId}/download-url`,
    );
    expect(urlResponse.status).toBe(200);
    const downloadUrl = urlResponse.body.url as string;

    const download = await request(app).get(downloadUrl);
    expect(download.status).toBe(200);
    expect(download.text).toBe(content.toString());
    expect(download.headers.etag).toBe(`"${sha256(content)}"`);
    expect(download.headers["accept-ranges"]).toBe("bytes");
    expect(download.headers["last-modified"]).toBeDefined();

    const range = await request(app).get(downloadUrl).set("range", "bytes=2-5");
    expect(range.status).toBe(206);
    expect(range.text).toBe("3456");
    expect(range.headers["content-range"]).toBe("bytes 2-5/8");

    const cached = await request(app)
      .get(downloadUrl)
      .set("if-none-match", `"${sha256(content)}"`);
    expect(cached.status).toBe(304);

    const invalidRange = await request(app)
      .get(downloadUrl)
      .set("range", "bytes=2-");
    expect(invalidRange.status).toBe(416);
  });

  it("rejects incomplete completion and supports cancellation", async () => {
    const app = createTestApplication();
    const createResponse = await request(app).post("/api/uploads").send({
      fileName: "sample.txt",
      fileSize: 8,
      mimeType: "text/plain",
    });
    const uploadId = createResponse.body.uploadId as string;

    const incomplete = await request(app)
      .post(`/api/uploads/${uploadId}/complete`)
      .send({ fileHash: "a".repeat(64) });
    expect(incomplete.status).toBe(409);

    const cancelled = await request(app).delete(`/api/uploads/${uploadId}`);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.status).toBe("CANCELLED");

    const status = await request(app).get(`/api/uploads/${uploadId}`);
    expect(status.body.status).toBe("CANCELLED");
  });
});