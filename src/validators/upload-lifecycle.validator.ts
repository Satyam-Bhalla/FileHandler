import { z } from "zod";

export const uploadIdSchema = z.string().uuid();

export const completeUploadSchema = z.object({
  fileHash: z.string().regex(/^[a-f0-9]{64}$/i),
});