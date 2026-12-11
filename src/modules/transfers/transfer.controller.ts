import { Request, Response } from "express";
import { AppError } from "../../utils/app-error.js";
// import { createTransferSchema } from "./transfer.schema.js";
import { TransferService } from "./transfer.service.js";
import { createTransferSchema } from "./transfer.schema.js";
import { string } from "zod";

export class TransferController {
  static async createTransfer(req: Request, res: Response) {
    const senderId = req.user?.id;
    if (!senderId) throw new AppError(401, "Unauthorized");

    // TODO 1: Read "idempotency-key" from req.headers
    // Ensure it is a string with length >= 8; otherwise throw new AppError(400, "Missing or invalid Idempotency-Key header");
    const idempotencyKey = req.headers["idempotency-key"];

    if (typeof idempotencyKey !== "string" || idempotencyKey.length < 8) {
      throw new AppError(400, "Missing or invalid Idempotency-Key header");
    }

    // TODO 2: Validate req.body with createTransferSchema.parse(req.body ?? {})
    const data = createTransferSchema.parse(req.body ?? {});
    // if (!data) return null
    // TODO 3: Call TransferService.transfer({ senderId, idempotencyKey, ...data })
    // Return res.status(result.statusCode).json({ status: "success", data: result.body });
    const result = await TransferService.transfer({
      senderId,
      idempotencyKey,
      ...data,
    });
    return res
      .status(result.statusCode)
      .json({ status: "success", data: result.body });
  }
}
