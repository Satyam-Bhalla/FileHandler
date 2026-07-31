import { app, cleanupJobs } from "./app.js";
import { config } from "./config/config.js";
import { sequelize } from "./database/sequelize.js";
import { startCleanupJobs } from "./jobs/cleanup-jobs.scheduler.js";
import { appLogger } from "./logger/app-logger.js";

const logger = appLogger.child("Server");

async function startServer(): Promise<void> {
  await sequelize.authenticate();
  logger.info("Database connection established");
  startCleanupJobs(
    cleanupJobs,
    config.cleanupIntervalSeconds,
    appLogger.child("CleanupScheduler"),
  );

  app.listen(config.port, () => {
    logger.info("File storage service started", { port: config.port });
  });
}

startServer().catch((error: unknown) => {
  logger.error("Failed to start the file storage service", { error });
  process.exit(1);
});