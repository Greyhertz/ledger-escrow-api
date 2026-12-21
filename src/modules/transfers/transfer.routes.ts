import { Router } from "express";
import { requireAuth } from "../../middlewares/auth-middleware.js";
import { createRateLimiter } from "../../middlewares/rate-limit.middleware.js";
import { TransferController } from "./transfer.controller.js";

export const transferRouter = Router();

transferRouter.use(requireAuth);
transferRouter.use(
  createRateLimiter({ keyPrefix: "transfers", windowSeconds: 60, maxRequests: 30 }),
);
transferRouter.post("/", TransferController.createTransfer);   