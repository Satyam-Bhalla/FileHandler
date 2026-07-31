import { randomUUID } from "node:crypto";

import type { RequestHandler } from "express";

import { runWithRequestId } from "../logger/request-context.js";

const requestIdPattern = /^[A-Za-z0-9_-]{1,128}$/;

export const requestIdMiddleware: RequestHandler = (
  request,
  response,
  next,
) => {
  const suppliedRequestId = request.header("x-request-id");
  const requestId =
    suppliedRequestId && requestIdPattern.test(suppliedRequestId)
      ? suppliedRequestId
      : randomUUID();

  response.locals.requestId = requestId;
  response.setHeader("x-request-id", requestId);
  runWithRequestId(requestId, next);
};