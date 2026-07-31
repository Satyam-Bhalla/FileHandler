import type { RequestHandler } from "express";

import type { Logger } from "../logger/logger.interface.js";

export function createRequestLogger(logger: Logger): RequestHandler {
  return (request, response, next) => {
    const startedAt = performance.now();

    logger.info("Request received", {
      method: request.method,
      path: request.path,
    });

    response.on("finish", () => {
      logger.info("Request completed", {
        method: request.method,
        path: request.path,
        status: response.statusCode,
        elapsedMs: Math.round(performance.now() - startedAt),
      });
    });

    next();
  };
}