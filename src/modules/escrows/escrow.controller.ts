// src/modules/escrows/escrow.controller.ts
import { Request, Response } from "express";
import { AppError } from "../../utils/app-error.js";
import { EscrowService } from "./escrow.service.js";
import { createEscrowSchema, escrowIdParamSchema } from "./escrows.schema.js";

export class EscrowController {
  static async create(req: Request, res: Response) {
    const buyerId = req.user?.id;
    if (!buyerId) throw new AppError(401, "Unauthorized");

    // TODO 1: Validate req.body ?? {} using createEscrowSchema.parse(...)
    const data = createEscrowSchema.parse(req.body ?? {});
    // TODO 2: Call await EscrowService.createEscrow(buyerId, data)
    const result = await EscrowService.createEscrow(buyerId, data);
    // TODO 3: Return res.status(201).json({ status: "success", data: result })
    return res.status(201).json({ status: "success", data: result });
  }

  static async release(req: Request, res: Response) {
    const userId = req.user?.id;
    if (!userId) throw new AppError(401, "Unauthorized");

    // TODO 1: Validate req.params using escrowIdParamSchema.parse(req.params)
    const { id } = escrowIdParamSchema.parse(req.params);
    // TODO 2: Call await EscrowService.releaseEscrow(id, userId)
    const result = await EscrowService.releaseEscrow(id, userId);
    // TODO 3: Return res.status(200).json({ status: "success", data: result })
    return res.status(200).json({ status: "success", data: result })
  }

  static async refund(req: Request, res: Response) {
    const userId = req.user?.id;
    if (!userId) throw new AppError(401, "Unauthorized");

    // TODO 1: Validate req.params using escrowIdParamSchema.parse(req.params)
    const {id} = escrowIdParamSchema.parse(req.params)
    // TODO 2: Call await EscrowService.refundEscrow(id, userId)
    const result = await EscrowService.refundEscrow(id, userId)
    // TODO 3: Return res.status(200).json({ status: "success", data: result })
    return res.status(200).json({ status: "success", data: result })
  }
}
