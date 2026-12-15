import { z } from "zod";

export const createEscrowSchema = z.object({
  sellerEmail: z.string().trim().toLowerCase().email("Invalid seller email"),
  amountKobo: z.number().int().positive("Amount must be greater than 0"),
  description: z.string().trim().min(3).max(250),
});

export const escrowIdParamSchema = z.object({
  id: z.string().uuid("Invalid escrow ID"),
});

export type CreateEscrowInput = z.infer<typeof createEscrowSchema>;