import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";

import { LocalStorageProvider } from "../storage/local-storage.provider.js";
import { testLogger } from "./test-logger.js";

async function readStream(stream: Readable): Promise<string> {
  const chunks: Buffer[] = [];

  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }

  return Buffer.concat(chunks).toString("utf8");
}

describe("LocalStorageProvider", () => {
  let uploadRoot: string;
  let provider: LocalStorageProvider;

  beforeEach(async () => {
    uploadRoot = await mkdtemp(path.join(os.tmpdir(), "file-storage-"));
    provider = new LocalStorageProvider(uploadRoot, testLogger);
  });

  afterEach(async () => {
    await rm(uploadRoot, { recursive: true, force: true });
  });

  it("saves and reads a chunk as a stream", async () => {
    await provider.saveChunk("upload-1", 0, Readable.from("first"));

    const stream = await provider.createChunkReadStream("upload-1", 0);

    await expect(readStream(stream)).resolves.toBe("first");
  });

  it("merges chunks in numerical order", async () => {
    await provider.saveChunk("upload-1", 0, Readable.from("first"));
    await provider.saveChunk("upload-1", 1, Readable.from("second"));

    const hash = await provider.mergeChunks(
      "upload-1",
      2,
      "completed/file-1",
    );

    await expect(
      readFile(path.join(uploadRoot, "completed", "file-1"), "utf8"),
    ).resolves.toBe("firstsecond");
    expect(hash).toBe(
      createHash("sha256").update("firstsecond").digest("hex"),
    );
  });

  it("reads a selected byte range from a completed file", async () => {
    await provider.saveChunk("upload-1", 0, Readable.from("0123456789"));
    await provider.mergeChunks("upload-1", 1, "completed/file-1");

    const stream = await provider.createFileReadStream("completed/file-1", {
      start: 2,
      end: 5,
    });

    await expect(readStream(stream)).resolves.toBe("2345");
  });

  it("deletes temporary chunks and completed files", async () => {
    await provider.saveChunk("upload-1", 0, Readable.from("content"));
    await provider.mergeChunks("upload-1", 1, "completed/file-1");

    await provider.deleteUploadChunks("upload-1");
    await provider.deleteFile("completed/file-1");

    await expect(provider.fileExists("completed/file-1")).resolves.toBe(false);
  });

  it("rejects paths outside the configured storage roots", async () => {
    await expect(provider.fileExists("../outside-file")).rejects.toThrow(
      "Storage path must remain inside its configured root.",
    );
    await expect(
      provider.saveChunk("../outside-upload", 0, Readable.from("content")),
    ).rejects.toThrow("Storage path must remain inside its configured root.");
  });
});