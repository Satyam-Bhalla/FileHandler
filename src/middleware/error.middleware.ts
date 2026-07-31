import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";

import type { Logger } from "../logger/logger.interface.js";
import { ServiceError } from "../shared/service-error.js";

const serviceErrorStatuses: Record<string, number> = {
  VALIDATION_FAILED: 400,
  INVALID_SIGNATURE: 403,
  SIGNATURE_EXPIRED: 403,
  UPLOAD_NOT_FOUND: 404,
  FILE_NOT_FOUND: 404,
  INVALID_UPLOAD_STATE: 409,
  CHUNK_ALREADY_EXISTS: 409,
  CHUNK_HASH_MISMATCH: 422,
  FILE_HASH_MISMATCH: 422,
  RANGE_NOT_SATISFIABLE: 416,
};

export function createErrorMiddleware(logger: Logger): ErrorRequestHandler {
  return (error: unknown, request, response, _next) => {
    if (error instanceof ZodError) {
      logger.warn("Request validation failed", {
        method: request.method,
        path: request.path,
        issues: error.issues.map(({ path, message }) => ({ path, message })),
      });
      response.status(400).json({
        success: false,
        error: {
          code: "VALIDATION_FAILED",
          message: "Request validation failed.",
        },
      });
      return;
    }

    if (error instanceof ServiceError) {
      logger.warn("Request failed", {
        method: request.method,
        path: request.path,
        code: error.code,
      });
      response.status(serviceErrorStatuses[error.code] ?? 500).json({
        success: false,
        error: {
          code: error.code,
          message: error.message,
        },
      });
      return;
    }

    logger.error("Unhandled request error", {
      method: request.method,
      path: request.path,
      error,
    });
    response.status(500).json({
      success: false,
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "An unexpected error occurred.",
      },
    });
  };
}