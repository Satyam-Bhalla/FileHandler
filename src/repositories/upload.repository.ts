import type {
  NewUpload,
  Upload,
  UploadStatus,
} from "../types/upload.js";

export interface UploadRepository {
  create(upload: NewUpload): Promise<void>;
  findById(uploadId: string): Promise<Upload | null>;
  findExpired(before: Date): Promise<Upload[]>;
  findByStatus(status: UploadStatus): Promise<Upload[]>;
  updateStatus(uploadId: string, status: UploadStatus): Promise<void>;
  transitionStatus(
    uploadId: string,
    from: UploadStatus[],
    to: UploadStatus,
  ): Promise<boolean>;
  completeUpload(
    uploadId: string,
    fileHash: string,
    storageKey: string,
    completedAt: Date,
  ): Promise<boolean>;
}