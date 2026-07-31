import { Router } from "express";

import {
  createSignedChunkUrlsController,
  uploadChunkController,
} from "../controllers/upload-chunk.controller.js";
import {
  cancelUploadController,
  completeUploadController,
  createUploadController,
  getUploadStatusController,
} from "../controllers/upload.controller.js";
import { validateBody } from "../middleware/validate-body.middleware.js";
import type { UploadChunkService } from "../services/upload-chunk.service.js";
import type { UploadService } from "../services/upload.service.js";
import { createUploadSchema } from "../validators/create-upload.validator.js";
import { signedChunkUrlsSchema } from "../validators/upload-chunk.validator.js";
import { completeUploadSchema } from "../validators/upload-lifecycle.validator.js";

export function createUploadRouter(
  uploadService: UploadService,
  uploadChunkService: UploadChunkService,
): Router {
  const router = Router();

  router.post(
    "/",
    validateBody(createUploadSchema),
    createUploadController(uploadService),
  );
  router.post(
    "/:uploadId/signed-urls",
    validateBody(signedChunkUrlsSchema),
    createSignedChunkUrlsController(uploadChunkService),
  );
  router.put(
    "/:uploadId/chunks/:chunkNumber",
    uploadChunkController(uploadChunkService),
  );
  router.get("/:uploadId", getUploadStatusController(uploadService));
  router.post(
    "/:uploadId/complete",
    validateBody(completeUploadSchema),
    completeUploadController(uploadService),
  );
  router.delete("/:uploadId", cancelUploadController(uploadService));

  return router;
}