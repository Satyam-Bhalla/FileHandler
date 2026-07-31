import express from "express";
import type { Express } from "express";

import type { Logger } from "./logger/logger.interface.js";
import { createErrorMiddleware } from "./middleware/error.middleware.js";
import { requestIdMiddleware } from "./middleware/request-id.middleware.js";
import { createRequestLogger } from "./middleware/request-logger.middleware.js";
import { createDownloadRouter } from "./routes/download.routes.js";
import { createUploadRouter } from "./routes/upload.routes.js";
import type { DownloadService } from "./services/download.service.js";
import type { UploadChunkService } from "./services/upload-chunk.service.js";
import type { UploadService } from "./services/upload.service.js";

interface ApplicationDependencies {
  uploadService: UploadService;
  uploadChunkService: UploadChunkService;
  downloadService: DownloadService;
  logger: Logger;
}

export function createApplication(
  dependencies: ApplicationDependencies,
): Express {
  const app = express();

  app.use(requestIdMiddleware);
  app.use(createRequestLogger(dependencies.logger.child("Request")));
  app.use(express.json());
  app.use(
    "/api/uploads",
    createUploadRouter(
      dependencies.uploadService,
      dependencies.uploadChunkService,
    ),
  );
  app.use("/api", createDownloadRouter(dependencies.downloadService));
  app.use(createErrorMiddleware(dependencies.logger.child("ErrorMiddleware")));

  return app;
}