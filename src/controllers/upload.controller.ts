import type { RequestHandler } from "express";

import type { UploadService } from "../services/upload.service.js";
import type { CreateUploadInput } from "../types/upload.js";
import { uploadIdSchema } from "../validators/upload-lifecycle.validator.js";

export function createUploadController(
  uploadService: UploadService,
): RequestHandler {
  return async (_request, response) => {
    const input = response.locals.body as CreateUploadInput;
    const result = await uploadService.createUpload(input);

    response.status(201).json(result);
  };
}

export function getUploadStatusController(
  uploadService: UploadService,
): RequestHandler {
  return async (request, response) => {
    const uploadId = uploadIdSchema.parse(request.params.uploadId);
    const result = await uploadService.getUploadStatus(uploadId);
    response.status(200).json(result);
  };
}

export function completeUploadController(
  uploadService: UploadService,
): RequestHandler {
  return async (request, response) => {
    const body = response.locals.body as { fileHash: string };
    const uploadId = uploadIdSchema.parse(request.params.uploadId);
    const result = await uploadService.completeUpload(
      uploadId,
      body.fileHash,
    );
    response.status(200).json(result);
  };
}

export function cancelUploadController(
  uploadService: UploadService,
): RequestHandler {
  return async (request, response) => {
    const uploadId = uploadIdSchema.parse(request.params.uploadId);
    const result = await uploadService.cancelUpload(uploadId);
    response.status(200).json(result);
  };
}