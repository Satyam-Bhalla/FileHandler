import { createHash } from "node:crypto";

import type { UploadRepository } from "../repositories/upload.repository.js";
import { UploadService } from "../services/upload.service.js";
import type {
  NewUpload,
  Upload,
  UploadStatus,
} from "../types/upload.js";
import { testLogger } from "./test-logger.js";

class TestUploadRepository
  implements
    Pick<
      UploadRepository,
      | "create"
      | "findById"
      | "transitionStatus"
      | "updateStatus"
      | "completeUpload"
    >
{
  createdUpload: NewUpload | undefined;
  updatedStatus: UploadStatus | undefined;
  completedHash: string | undefined;

  constructor(private readonly selectedUpload: Upload | null = null) {}

  async create(upload: NewUpload): Promise<void> {
    this.createdUpload = upload;
  }

  async findById(_uploadId: string): Promise<Upload | null> {
    return this.selectedUpload;
  }

  async transitionStatus(
    _uploadId: string,
    _from: UploadStatus[],
    _to: UploadStatus,
  ): Promise<boolean> {
    return true;
  }

  async updateStatus(
    _uploadId: string,
    status: UploadStatus,
  ): Promise<void> {
    this.updatedStatus = status;
  }

  async completeUpload(
    _uploadId: string,
    fileHash: string,
    _storageKey: string,
    _completedAt: Date,
  ): Promise<boolean> {
    this.completedHash = fileHash;
    return true;
  }
}

const chunks = {
  findChunkNumbers: async (_uploadId: string): Promise<number[]> => [],
  deleteByUploadId: async (_uploadId: string): Promise<void> => {},
};

const storage = {
  mergeChunks: async (
    _uploadId: string,
    _totalChunks: number,
    _storageKey: string,
  ): Promise<string> => "a".repeat(64),
  deleteUploadChunks: async (_uploadId: string): Promise<void> => {},
  deleteFile: async (_storageKey: string): Promise<void> => {},
};

const settings = {
  chunkSize: 5,
  maxFileSize: 20,
  uploadExpirationSeconds: 60,
};

function createService(
  repository = new TestUploadRepository(),
  selectedChunks = chunks,
  selectedStorage = storage,
): UploadService {
  return new UploadService(
    repository,
    selectedChunks,
    selectedStorage,
    settings,
    testLogger,
  );
}

const activeUpload: Upload = {
  id: "upload-1",
  originalFileName: "sample.txt",
  storedFileName: "stored-file",
  mimeType: "text/plain",
  fileSize: 10,
  chunkSize: 5,
  totalChunks: 2,
  uploadedChunks: 2,
  status: "UPLOADING",
  lastActivityAt: new Date(),
  expiresAt: new Date(),
  fileHash: null,
  storageKey: null,
  completedAt: null,
};

describe("UploadService", () => {
  it("creates an upload session with the expected chunk count", async () => {
    const repository = new TestUploadRepository();
    const service = createService(repository);

    const result = await service.createUpload({
      fileName: "sample.txt",
      fileSize: 11,
      mimeType: "text/plain",
    });

    expect(result).toEqual({
      uploadId: expect.any(String),
      chunkSize: 5,
      totalChunks: 3,
      status: "CREATED",
    });
    expect(repository.createdUpload).toMatchObject({
      id: result.uploadId,
      originalFileName: "sample.txt",
      storedFileName: result.uploadId,
      uploadedChunks: 0,
      status: "CREATED",
    });
  });

  it("rejects files larger than the configured limit", async () => {
    const service = createService();

    await expect(
      service.createUpload({
        fileName: "large.bin",
        fileSize: 21,
        mimeType: "application/octet-stream",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("returns upload status with uploaded chunk numbers", async () => {
    const service = createService(new TestUploadRepository(activeUpload), {
      ...chunks,
      findChunkNumbers: async () => [0, 1],
    });

    await expect(service.getUploadStatus("upload-1")).resolves.toEqual({
      uploadId: "upload-1",
      status: "UPLOADING",
      uploadedChunks: 2,
      totalChunks: 2,
      uploadedChunkNumbers: [0, 1],
    });
  });

  it("merges and completes an upload with the expected final hash", async () => {
    const content = "firstsecond";
    const fileHash = createHash("sha256").update(content).digest("hex");
    const repository = new TestUploadRepository(activeUpload);
    const service = createService(
      repository,
      {
        ...chunks,
        findChunkNumbers: async () => [0, 1],
      },
      {
        ...storage,
        mergeChunks: async () => fileHash,
      },
    );

    await expect(
      service.completeUpload("upload-1", fileHash),
    ).resolves.toMatchObject({ status: "COMPLETED" });
    expect(repository.completedHash).toBe(fileHash);
  });

  it("marks completion as failed when the final hash differs", async () => {
    const repository = new TestUploadRepository(activeUpload);
    let deleted = false;
    const service = createService(
      repository,
      {
        ...chunks,
        findChunkNumbers: async () => [0, 1],
      },
      {
        ...storage,
        deleteFile: async () => {
          deleted = true;
        },
      },
    );

    await expect(
      service.completeUpload("upload-1", "b".repeat(64)),
    ).rejects.toMatchObject({ code: "FILE_HASH_MISMATCH" });
    expect(repository.updatedStatus).toBe("FAILED");
    expect(deleted).toBe(true);
  });

  it("cancels an active upload and removes its chunks", async () => {
    const repository = new TestUploadRepository(activeUpload);
    let chunksDeleted = false;
    const service = createService(repository, {
      ...chunks,
      deleteByUploadId: async () => {
        chunksDeleted = true;
      },
    });

    await expect(service.cancelUpload("upload-1")).resolves.toEqual({
      status: "CANCELLED",
    });
    expect(chunksDeleted).toBe(true);
  });
});