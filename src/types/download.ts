import type { Readable } from "node:stream";

export interface ByteRange {
  start: number;
  end: number;
}

export interface DownloadFile {
  stream: Readable;
  fileName: string;
  mimeType: string;
  fileSize: number;
  selectedByteCount: number;
  fileHash: string;
  completedAt: Date;
  range: ByteRange | null;
}