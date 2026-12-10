// src/modules/webhooks/webhook.controller.ts
import { createHmac, timingSafeEqual } from "node:crypto";
import { Request, Response } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/app-error.js";
import { WebhookService } from "./webhook.service.js";

function isValidPaystackSignature(
  signature: string | undefined,
  rawBody: Buffer,
  secret: string,
): boolean {
  if (!signature) return false;

  const expected = createHmac("sha512", secret).update(rawBody).digest();
  const received = Buffer.from(signature, "hex");

  return (
    received.length === expected.length && timingSafeEqual(received, expected)
  );
}

// Hint: Define the Zod schema for Paystack's `charge.success` payload
const paystackChargeSchema = z.object({
  event: z.literal("charge.success"),
  data: z.object({
    reference: z.string().trim().min(1),
    amount: z.number().int().positive(), // Paystack sends amount in kobo
    currency: z.string().trim().toUpperCase(),
    customer: z.object({
      email: z.string().trim().toLowerCase().email(),
    }),
  }),
});

export class WebhookController {
  static async handlePaystack(req: Request, res: Response) {
    // TODO 1: Read header & rawBody safely
    // Note: Express types headers as `string | string[] | undefined`
    const rawSig = req.headers["x-paystack-signature"];
    const signature = typeof rawSig === "string" ? rawSig : undefined;

    // Check `!req.rawBody` OR `!isValidPaystackSignature(signature, req.rawBody, env.PAYSTACK_SECRET_KEY)`
    if (
      !req.rawBody ||
      !isValidPaystackSignature(signature, req.rawBody, env.PAYSTACK_SECRET_KEY)
    )
      // -> throw new AppError(401, "Invalid webhook signature");
      throw new AppError(401, "Invalid webhook signature");
    // TODO 2: Ignore non-"charge.success" events (e.g. "charge.failed", "transfer.success")
    //  if (req.body?.event !== "charge.success") {
    //   return res.status(200).json({ status: "success", received: true });
    // }
    if (req.body?.event !== "charge.success") {
      return res.status(200).json({ status: "success", received: true });
    }

    // TODO 3: Validate req.body with paystackChargeSchema.parse(req.body)
    const parsed = paystackChargeSchema.parse(req.body);
    // Also check: if (parsed.data.currency !== "NGN") -> throw new AppError(400, "Unsupported currency");
    if (parsed.data.currency !== "NGN") {
      throw new AppError(400, "Usupported currencuy");
    }
    const result = await WebhookService.processPaystackDeposit({
      reference: parsed.data.reference,
      amountKobo: parsed.data.amount,
      email: parsed.data.customer.email,
      currency: parsed.data.currency,
    });
    return res.status(200).json({ status: "success", data: result });
  }
}
