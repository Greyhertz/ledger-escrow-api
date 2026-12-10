// src/modules/wallets/wallet.controller.ts
import { Request, Response } from "express";
import { WalletService } from "./wallet.service.js";

import { z } from "zod";
import { AppError } from "../../utils/app-error.js";

const ledgerQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export class WalletController {
  static async getMyWallet(req: Request, res: Response) {
    const userId = req.user?.id;
    if (!userId) throw new AppError(401, "Unauthorized");
    const result = await WalletService.getUserWallet(userId);
    return res.status(200).json({ status: "success", data: result });
  }

  static async getMyLedger(req: Request, res: Response) {
    const userId = req.user?.id;
    if (!userId) throw new AppError(401, "Unauthorized");
    const { page, limit } = ledgerQuerySchema.parse(req.query);
    const result = await WalletService.getUserLedger(userId, page, limit);
    return res.status(200).json({ status: "success", data: result });
  }
}
