import path from "node:path";
import { fileURLToPath } from "node:url";

import { appLogger } from "../logger/app-logger.js";
import { createMigrator } from "./migrator.js";
import { sequelize } from "./sequelize.js";

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const logger = appLogger.child("DatabaseMigration");
const migrator = createMigrator(
  sequelize,
  path.join(currentDirectory, "migrations", "*.js"),
  logger,
);

async function run(): Promise<void> {
  const command = process.argv[2] ?? "up";

  if (command === "up") {
    await migrator.up();
  } else if (command === "down") {
    await migrator.down();
  } else {
    throw new Error(`Unknown migration command: ${command}`);
  }

  await sequelize.close();
}

run().catch(async (error: unknown) => {
  logger.error("Database migration failed", { error });
  await sequelize.close();
  process.exit(1);
});