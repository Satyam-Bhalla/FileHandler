import path from "node:path";
import { fileURLToPath } from "node:url";

import { Sequelize } from "sequelize";

import { createMigrator } from "../database/migrator.js";
import { testLogger } from "./test-logger.js";

const databaseUrl = process.env.TEST_DATABASE_URL;
const describeWithDatabase = databaseUrl ? describe : describe.skip;

describeWithDatabase("database migrations", () => {
  let sequelize: Sequelize;

  beforeAll(async () => {
    sequelize = new Sequelize(databaseUrl!, {
      dialect: "postgres",
      logging: false,
    });
    const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
    const migrator = createMigrator(
      sequelize,
      path.join(currentDirectory, "..", "database", "migrations", "*.ts"),
      testLogger,
    );

    await migrator.up();
  });

  afterAll(async () => {
    if (sequelize) await sequelize.close();
  });

  it("creates uploads and upload_chunks with required constraints", async () => {
    const queryInterface = sequelize.getQueryInterface();
    const tables = (await queryInterface.showAllTables()).map(String);
    const uploads = await queryInterface.describeTable("uploads");
    const chunkIndexes = await queryInterface.showIndex("upload_chunks");
    const foreignKeys = await queryInterface.getForeignKeyReferencesForTable(
      "upload_chunks",
    );

    expect(tables).toEqual(
      expect.arrayContaining(["uploads", "upload_chunks"]),
    );
    expect(uploads.file_size?.type).toContain("BIGINT");
    expect(uploads.file_hash?.type).toContain("CHARACTER VARYING(64)");
    expect(chunkIndexes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          unique: true,
          fields: expect.arrayContaining([
            expect.objectContaining({ attribute: "upload_id" }),
            expect.objectContaining({ attribute: "chunk_number" }),
          ]),
        }),
      ]),
    );
    expect(foreignKeys).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          columnName: "upload_id",
          referencedTableName: "uploads",
          referencedColumnName: "id",
        }),
      ]),
    );
  });
});