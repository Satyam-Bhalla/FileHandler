import { pipeline } from "node:stream/promises";

import type { RequestHandler } from "express";

import type { DownloadService } from "../services/download.service.js";
import { ServiceError } from "../shared/service-error.js";
import type { ByteRange } from "../types/download.js";
import {
  downloadParamsSchema,
  downloadQuerySchema,
} from "../validators/download.validator.js";

export function createDownloadUrlController(
  downloadService: DownloadService,
): RequestHandler {
  return async (request, response) => {
    const { uploadId } = downloadParamsSchema.parse(request.params);
    const result = await downloadService.createDownloadUrl(uploadId);
    response.status(200).json(result);
  };
}

export function downloadFileController(
  downloadService: DownloadService,
): RequestHandler {
  return async (request, response) => {
    const { uploadId } = downloadParamsSchema.parse(request.params);
    const { expires, signature } = downloadQuerySchema.parse(request.query);
    downloadService.verifyDownloadAccess(uploadId, expires, signature);

    const range = parseRange(request.header("range"));
    const file = await downloadService.getFile(uploadId, range);
    const etag = `"${file.fileHash}"`;

    response.setHeader("Accept-Ranges", "bytes");
    response.setHeader("ETag", etag);
    response.setHeader("Last-Modified", file.completedAt.toUTCString());
    response.setHeader("Content-Type", file.mimeType);
    response.setHeader(
      "Content-Disposition",
      createContentDisposition(file.fileName),
    );

    if (!range && request.header("if-none-match") === etag) {
      file.stream.destroy();
      response.status(304).end();
      return;
    }

    response.setHeader("Content-Length", String(file.selectedByteCount));
    if (range) {
      response.status(206);
      response.setHeader(
        "Content-Range",
        `bytes ${range.start}-${range.end}/${file.fileSize}`,
      );
    }

    await pipeline(file.stream, response);
  };
}

function parseRange(header: string | undefined): ByteRange | null {
  if (!header) {
    return null;
  }

  const match = /^bytes=(\d+)-(\d+)$/.exec(header);
  if (!match) {
    throw new ServiceError(
      "RANGE_NOT_SATISFIABLE",
      "Requested byte range is not satisfiable.",
    );
  }

  return {
    start: Number(match[1]),
    end: Number(match[2]),
  };
}

function createContentDisposition(fileName: string): string {
  const fallback = fileName
    .replace(/[^\x20-\x7E]/g, "_")
    .replace(/["\\]/g, "_");
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}