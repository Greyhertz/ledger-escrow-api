import { Router } from "express";
import { requireAuth } from "../../middlewares/auth-middleware.js";
import { EscrowController } from "./escrow.controller.js";

export const escrowRouter = Router();

escrowRouter.use(requireAuth);
escrowRouter.post("/", EscrowController.create);
escrowRouter.post("/:id/release", EscrowController.release);
escrowRouter.post("/:id/refund", EscrowController.refund);