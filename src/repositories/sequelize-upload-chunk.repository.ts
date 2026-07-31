import { QueryTypes } from "sequelize";
import type { Sequelize } from "sequelize";

import type { NewUploadChunk } from "../types/upload-chunk.js";
import type { UploadChunkRepository } from "./upload-chunk.repository.js";

export class SequelizeUploadChunkRepository
  implements UploadChunkRepository
{
  constructor(private readonly sequelize: Sequelize) {}

  async exists(uploadId: string, chunkNumber: number): Promise<boolean> {
    const rows = await this.sequelize.query<{ exists: boolean }>(
      `SELECT EXISTS (
        SELECT 1
        FROM upload_chunks
        WHERE upload_id = :uploadId AND chunk_number = :chunkNumber
      ) AS "exists"`,
      {
        replacements: { uploadId, chunkNumber },
        type: QueryTypes.SELECT,
      },
    );

    return rows[0]?.exists ?? false;
  }

  async create(
    chunk: NewUploadChunk,
    uploadExpiresAt: Date,
  ): Promise<void> {
    await this.sequelize.transaction(async (transaction) => {
      await this.sequelize.query(
        `INSERT INTO upload_chunks (
          id,
          upload_id,
          chunk_number,
          chunk_hash,
          chunk_size,
          uploaded_at
        ) VALUES (
          :id,
          :uploadId,
          :chunkNumber,
          :chunkHash,
          :chunkSize,
          :uploadedAt
        )`,
        {
          replacements: { ...chunk },
          transaction,
        },
      );

      await this.sequelize.query(
        `UPDATE uploads
        SET
          uploaded_chunks = uploaded_chunks + 1,
          status = CASE WHEN status = 'CREATED' THEN 'UPLOADING' ELSE status END,
          last_activity_at = :uploadedAt,
          expires_at = :uploadExpiresAt,
          updated_at = :uploadedAt
        WHERE id = :uploadId`,
        {
          replacements: {
            uploadId: chunk.uploadId,
            uploadedAt: chunk.uploadedAt,
            uploadExpiresAt,
          },
          transaction,
        },
      );
    });
  }

  async findChunkNumbers(uploadId: string): Promise<number[]> {
    const rows = await this.sequelize.query<{ chunkNumber: number }>(
      `SELECT chunk_number AS "chunkNumber"
      FROM upload_chunks
      WHERE upload_id = :uploadId
      ORDER BY chunk_number ASC`,
      {
        replacements: { uploadId },
        type: QueryTypes.SELECT,
      },
    );

    return rows.map(({ chunkNumber }) => chunkNumber);
  }

  async deleteByUploadId(uploadId: string): Promise<void> {
    await this.sequelize.query(
      `DELETE FROM upload_chunks
      WHERE upload_id = :uploadId`,
      {
        replacements: { uploadId },
      },
    );
  }
}