export interface NewUploadChunk {
  id: string;
  uploadId: string;
  chunkNumber: number;
  chunkHash: string;
  chunkSize: number;
  uploadedAt: Date;
}