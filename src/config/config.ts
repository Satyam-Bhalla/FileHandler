import "dotenv/config";

import { z } from "zod";

const environmentSchema = z.object({
  LOG_LEVEL: z.enum(["DEBUG", "INFO", "WARN", "ERROR"]).default("INFO"),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required."),
  CHUNK_SIZE: z.coerce.number().int().positive().default(5 * 1024 * 1024),
  MAX_FILE_SIZE: z.coerce
    .number()
    .int()
    .positive()
    .default(5 * 1024 * 1024 * 1024),
  UPLOAD_EXPIRATION_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(24 * 60 * 60),
  SIGNED_URL_EXPIRATION_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(15 * 60),
  SIGNING_SECRET: z.string().min(1, "SIGNING_SECRET is required."),
  UPLOAD_ROOT: z.string().min(1).default("storage-data"),
  CLEANUP_INTERVAL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(60 * 60),
});

const environment = environmentSchema.parse(process.env);

export const config = {
  logLevel: environment.LOG_LEVEL,
  port: environment.PORT,
  databaseUrl: environment.DATABASE_URL,
  chunkSize: environment.CHUNK_SIZE,
  maxFileSize: environment.MAX_FILE_SIZE,
  uploadExpirationSeconds: environment.UPLOAD_EXPIRATION_SECONDS,
  signedUrlExpirationSeconds: environment.SIGNED_URL_EXPIRATION_SECONDS,
  signingSecret: environment.SIGNING_SECRET,
  uploadRoot: environment.UPLOAD_ROOT,
  cleanupIntervalSeconds: environment.CLEANUP_INTERVAL_SECONDS,
};