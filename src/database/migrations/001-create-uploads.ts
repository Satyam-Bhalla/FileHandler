import { DataTypes } from "sequelize";
import type { QueryInterface } from "sequelize";
import type { MigrationFn } from "umzug";

export const up: MigrationFn<QueryInterface> = async ({ context }) => {
  await context.createTable("uploads", {
    id: {
      type: DataTypes.UUID,
      primaryKey: true,
      allowNull: false,
    },
    original_file_name: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    stored_file_name: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    mime_type: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    file_size: {
      type: DataTypes.BIGINT,
      allowNull: false,
    },
    chunk_size: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    total_chunks: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    uploaded_chunks: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    file_hash: {
      type: DataTypes.STRING(64),
      allowNull: true,
    },
    status: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    storage_key: {
      type: DataTypes.STRING,
      allowNull: true,
    },
    last_activity_at: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    expires_at: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    completed_at: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    created_at: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    updated_at: {
      type: DataTypes.DATE,
      allowNull: false,
    },
  });

  await context.addIndex("uploads", ["status"]);
  await context.addIndex("uploads", ["last_activity_at"]);
};

export const down: MigrationFn<QueryInterface> = async ({ context }) => {
  await context.dropTable("uploads");
};