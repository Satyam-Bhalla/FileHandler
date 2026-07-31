import { Router } from "express";

import {
  createDownloadUrlController,
  downloadFileController,
} from "../controllers/download.controller.js";
import type { DownloadService } from "../services/download.service.js";

export function createDownloadRouter(
  downloadService: DownloadService,
): Router {
  const router = Router();

  router.get(
    "/uploads/:uploadId/download-url",
    createDownloadUrlController(downloadService),
  );
  router.get("/download/:uploadId", downloadFileController(downloadService));

  return router;
}