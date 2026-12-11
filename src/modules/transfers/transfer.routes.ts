import { Router } from "express";
import { TransferController } from "./transfer.controller.js";
import { requireAuth } from "../../middlewares/auth-middleware.js";

export const transferRouter = Router();
transferRouter.use(requireAuth);
transferRouter.post("/", TransferController.createTransfer);
