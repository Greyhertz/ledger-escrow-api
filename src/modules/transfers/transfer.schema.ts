import { z } from "zod";

export const createTransferSchema = z.object({
  recipientEmail: z
    .string()
    .trim()
    .toLowerCase()
    .email("Invalid recipient email"),
  amountKobo: z.number().int().positive("Amount must be greater than 0"),
  description: z.string().trim().max(200).optional(),
});

export type CreateTransferInput = z.infer<typeof createTransferSchema>;
