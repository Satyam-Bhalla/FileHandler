import { z } from "zod";

export const createUploadSchema = z.object({
  fileName: z.string().trim().min(1),
  fileSize: z.number().int().positive(),
  mimeType: z.string().trim().min(1),
});