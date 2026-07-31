import { z } from "zod";

export const signedChunkUrlsSchema = z.object({
  chunkNumbers: z.array(z.number().int().nonnegative()).min(1),
});

export const uploadChunkParamsSchema = z.object({
  uploadId: z.string().uuid(),
  chunkNumber: z.coerce.number().int().nonnegative(),
});

export const uploadChunkQuerySchema = z.object({
  expires: z.coerce.number().int().positive(),
  signature: z.string().regex(/^[a-f0-9]{64}$/i),
});

export const chunkHashSchema = z.string().regex(/^[a-f0-9]{64}$/i);