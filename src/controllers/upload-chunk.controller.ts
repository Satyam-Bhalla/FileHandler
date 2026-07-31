import type { RequestHandler } from "express";

import type { UploadChunkService } from "../services/upload-chunk.service.js";
import {
  chunkHashSchema,
  uploadChunkParamsSchema,
  uploadChunkQuerySchema,
} from "../validators/upload-chunk.validator.js";

export function createSignedChunkUrlsController(
  uploadChunkService: UploadChunkService,
): RequestHandler {
  return async (request, response) => {
    const uploadId = uploadChunkParamsSchema.shape.uploadId.parse(
      request.params.uploadId,
    );
    const body = response.locals.body as { chunkNumbers: number[] };
    const urls = await uploadChunkService.createSignedUrls(
      uploadId,
      body.chunkNumbers,
    );

    response.status(200).json({ urls });
  };
}

export function uploadChunkController(
  uploadChunkService: UploadChunkService,
): RequestHandler {
  return async (request, response) => {
    const params = uploadChunkParamsSchema.parse(request.params);
    const query = uploadChunkQuerySchema.parse(request.query);
    const expectedHash = chunkHashSchema.parse(request.header("x-chunk-hash"));

    await uploadChunkService.uploadChunk({
      uploadId: params.uploadId,
      chunkNumber: params.chunkNumber,
      expectedHash,
      expires: query.expires,
      signature: query.signature,
      source: request,
    });

    response.status(200).json({
      message: "Chunk uploaded successfully",
    });
  };
}