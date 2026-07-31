import { CleanupCancelledUploadsJob } from "../jobs/cleanup-cancelled-uploads.job.js";
import { CleanupExpiredUploadsJob } from "../jobs/cleanup-expired-uploads.job.js";
import type { Upload, UploadStatus } from "../types/upload.js";
import { testLogger } from "./test-logger.js";

function createUpload(id: string, status: UploadStatus): Upload {
  return {
    id,
    originalFileName: "sample.txt",
    storedFileName: id,
    mimeType: "text/plain",
    fileSize: 5,
    chunkSize: 5,
    totalChunks: 1,
    uploadedChunks: 1,
    status,
    lastActivityAt: new Date(),
    expiresAt: new Date(),
    fileHash: null,
    storageKey: null,
    completedAt: null,
  };
}

describe("cleanup jobs", () => {
  it("expires active uploads and removes their temporary data", async () => {
    const updates: Array<{ uploadId: string; status: UploadStatus }> = [];
    const deletedStorage: string[] = [];
    const deletedMetadata: string[] = [];
    const uploadRepository = {
      findExpired: async () => [createUpload("upload-1", "UPLOADING")],
      updateStatus: async (uploadId: string, status: UploadStatus) => {
        updates.push({ uploadId, status });
      },
    };
    const job = new CleanupExpiredUploadsJob(
      uploadRepository,
      {
        deleteByUploadId: async (uploadId: string) => {
          deletedMetadata.push(uploadId);
        },
      },
      {
        deleteUploadChunks: async (uploadId: string) => {
          deletedStorage.push(uploadId);
        },
      },
      testLogger,
    );

    await job.run();

    expect(updates).toEqual([{ uploadId: "upload-1", status: "EXPIRED" }]);
    expect(deletedStorage).toEqual(["upload-1"]);
    expect(deletedMetadata).toEqual(["upload-1"]);
  });

  it("continues expired cleanup after an individual failure", async () => {
    const deletedMetadata: string[] = [];
    const job = new CleanupExpiredUploadsJob(
      {
        findExpired: async () => [
          createUpload("upload-1", "EXPIRED"),
          createUpload("upload-2", "EXPIRED"),
        ],
        updateStatus: async () => {},
      },
      {
        deleteByUploadId: async (uploadId: string) => {
          deletedMetadata.push(uploadId);
        },
      },
      {
        deleteUploadChunks: async (uploadId: string) => {
          if (uploadId === "upload-1") {
            throw new Error("Storage unavailable");
          }
        },
      },
      testLogger,
    );

    await job.run();

    expect(deletedMetadata).toEqual(["upload-2"]);
  });

  it("cleans cancelled data without deleting upload records", async () => {
    const deletedStorage: string[] = [];
    const deletedMetadata: string[] = [];
    const job = new CleanupCancelledUploadsJob(
      {
        findByStatus: async () => [createUpload("upload-1", "CANCELLED")],
      },
      {
        deleteByUploadId: async (uploadId: string) => {
          deletedMetadata.push(uploadId);
        },
      },
      {
        deleteUploadChunks: async (uploadId: string) => {
          deletedStorage.push(uploadId);
        },
      },
      testLogger,
    );

    await job.run();

    expect(deletedStorage).toEqual(["upload-1"]);
    expect(deletedMetadata).toEqual(["upload-1"]);
  });
});