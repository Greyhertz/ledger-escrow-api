// wallet.routes.ts
import { Router } from "express";
// import { requireAuth } from "../../middlewares/auth.middleware.js";
import { requireAuth } from "../../middlewares/auth-middleware.js";
import { WalletController } from "./wallet.controller.js";

export const walletRouter = Router();

walletRouter.use(requireAuth); // Protects all routes below!
walletRouter.get("/me", WalletController.getMyWallet);
walletRouter.get("/me/ledger", WalletController.getMyLedger);