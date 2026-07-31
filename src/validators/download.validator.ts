import { z } from "zod";

export const downloadParamsSchema = z.object({
  uploadId: z.string().uuid(),
});

export const downloadQuerySchema = z.object({
  expires: z.coerce.number().int().positive(),
  signature: z.string().regex(/^[a-f0-9]{64}$/i),
});