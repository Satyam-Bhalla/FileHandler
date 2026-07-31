import { DataTypes } from "sequelize";
import type { QueryInterface } from "sequelize";
import type { MigrationFn } from "umzug";

export const up: MigrationFn<QueryInterface> = async ({ context }) => {
  await context.createTable("upload_chunks", {
    id: {
      type: DataTypes.UUID,
      primaryKey: true,
      allowNull: false,
    },
    upload_id: {
      type: DataTypes.UUID,
      allowNull: false,
      references: {
        model: "uploads",
        key: "id",
      },
      onDelete: "CASCADE",
    },
    chunk_number: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    chunk_hash: {
      type: DataTypes.STRING(64),
      allowNull: false,
    },
    chunk_size: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    uploaded_at: {
      type: DataTypes.DATE,
      allowNull: false,
    },
  });

  await context.addIndex("upload_chunks", ["upload_id"]);
  await context.addIndex("upload_chunks", ["upload_id", "chunk_number"], {
    unique: true,
  });
};

export const down: MigrationFn<QueryInterface> = async ({ context }) => {
  await context.dropTable("upload_chunks");
};