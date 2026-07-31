import { QueryTypes } from "sequelize";
import type { Sequelize } from "sequelize";

import type { NewUpload, Upload, UploadStatus } from "../types/upload.js";
import type { UploadRepository } from "./upload.repository.js";

interface UploadRow {
  id: string;
  originalFileName: string;
  storedFileName: string;
  mimeType: string;
  fileSize: string;
  chunkSize: number;
  totalChunks: number;
  uploadedChunks: number;
  status: UploadStatus;
  lastActivityAt: Date;
  expiresAt: Date;
  fileHash: string | null;
  storageKey: string | null;
  completedAt: Date | null;
}

const uploadColumns = `
  id,
  original_file_name AS "originalFileName",
  stored_file_name AS "storedFileName",
  mime_type AS "mimeType",
  file_size AS "fileSize",
  chunk_size AS "chunkSize",
  total_chunks AS "totalChunks",
  uploaded_chunks AS "uploadedChunks",
  status,
  last_activity_at AS "lastActivityAt",
  expires_at AS "expiresAt",
  file_hash AS "fileHash",
  storage_key AS "storageKey",
  completed_at AS "completedAt"`;

function mapUpload(row: UploadRow): Upload {
  return {
    ...row,
    fileSize: Number(row.fileSize),
  };
}

export class SequelizeUploadRepository implements UploadRepository {
  constructor(private readonly sequelize: Sequelize) {}

  async create(upload: NewUpload): Promise<void> {
    await this.sequelize.query(
      `INSERT INTO uploads (
        id,
        original_file_name,
        stored_file_name,
        mime_type,
        file_size,
        chunk_size,
        total_chunks,
        uploaded_chunks,
        status,
        last_activity_at,
        expires_at,
        created_at,
        updated_at
      ) VALUES (
        :id,
        :originalFileName,
        :storedFileName,
        :mimeType,
        :fileSize,
        :chunkSize,
        :totalChunks,
        :uploadedChunks,
        :status,
        :lastActivityAt,
        :expiresAt,
        :createdAt,
        :updatedAt
      )`,
      {
        replacements: {
          ...upload,
          createdAt: upload.lastActivityAt,
          updatedAt: upload.lastActivityAt,
        },
      },
    );
  }

  async findById(uploadId: string): Promise<Upload | null> {
    const uploads = await this.sequelize.query<UploadRow>(
      `SELECT ${uploadColumns}
      FROM uploads
      WHERE id = :uploadId`,
      {
        replacements: { uploadId },
        type: QueryTypes.SELECT,
      },
    );
    const upload = uploads[0];

    if (!upload) {
      return null;
    }

    return mapUpload(upload);
  }

  async findExpired(before: Date): Promise<Upload[]> {
    const uploads = await this.sequelize.query<UploadRow>(
      `SELECT ${uploadColumns}
      FROM uploads
      WHERE expires_at <= :before
        AND status IN ('CREATED', 'UPLOADING', 'EXPIRED')`,
      {
        replacements: { before },
        type: QueryTypes.SELECT,
      },
    );

    return uploads.map(mapUpload);
  }

  async findByStatus(status: UploadStatus): Promise<Upload[]> {
    const uploads = await this.sequelize.query<UploadRow>(
      `SELECT ${uploadColumns}
      FROM uploads
      WHERE status = :status`,
      {
        replacements: { status },
        type: QueryTypes.SELECT,
      },
    );

    return uploads.map(mapUpload);
  }

  async updateStatus(
    uploadId: string,
    status: UploadStatus,
  ): Promise<void> {
    await this.sequelize.query(
      `UPDATE uploads
      SET status = :status, updated_at = :updatedAt
      WHERE id = :uploadId`,
      {
        replacements: {
          uploadId,
          status,
          updatedAt: new Date(),
        },
      },
    );
  }

  async transitionStatus(
    uploadId: string,
    from: UploadStatus[],
    to: UploadStatus,
  ): Promise<boolean> {
    const rows = await this.sequelize.query<{ id: string }>(
      `UPDATE uploads
      SET status = :to, updated_at = :updatedAt
      WHERE id = :uploadId AND status IN (:from)
      RETURNING id`,
      {
        replacements: {
          uploadId,
          from,
          to,
          updatedAt: new Date(),
        },
        type: QueryTypes.SELECT,
      },
    );

    return rows.length === 1;
  }

  async completeUpload(
    uploadId: string,
    fileHash: string,
    storageKey: string,
    completedAt: Date,
  ): Promise<boolean> {
    const rows = await this.sequelize.query<{ id: string }>(
      `UPDATE uploads
      SET
        status = 'COMPLETED',
        file_hash = :fileHash,
        storage_key = :storageKey,
        completed_at = :completedAt,
        updated_at = :completedAt
      WHERE id = :uploadId AND status = 'VERIFYING'
      RETURNING id`,
      {
        replacements: {
          uploadId,
          fileHash,
          storageKey,
          completedAt,
        },
        type: QueryTypes.SELECT,
      },
    );

    return rows.length === 1;
  }
}