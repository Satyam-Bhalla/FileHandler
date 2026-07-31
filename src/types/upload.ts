export type UploadStatus =
  | "CREATED"
  | "UPLOADING"
  | "VERIFYING"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED"
  | "EXPIRED";

export interface CreateUploadInput {
  fileName: string;
  fileSize: number;
  mimeType: string;
}

export interface NewUpload {
  id: string;
  originalFileName: string;
  storedFileName: string;
  mimeType: string;
  fileSize: number;
  chunkSize: number;
  totalChunks: number;
  uploadedChunks: number;
  status: UploadStatus;
  lastActivityAt: Date;
  expiresAt: Date;
}

export interface Upload extends NewUpload {
  fileHash: string | null;
  storageKey: string | null;
  completedAt: Date | null;
}

export interface CreateUploadResult {
  uploadId: string;
  chunkSize: number;
  totalChunks: number;
  status: UploadStatus;
}

export interface UploadStatusResult {
  uploadId: string;
  status: UploadStatus;
  uploadedChunks: number;
  totalChunks: number;
  uploadedChunkNumbers: number[];
}