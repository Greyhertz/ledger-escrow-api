import express from "express";
import cors from "cors";
import helmet from "helmet";
import { prisma } from "./config/prisma.js";
import { redis } from "./config/redis.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { walletRouter } from "./modules/wallets/wallet.routes.js";
import { ErrorHandler } from "./middlewares/errors.middleware.js";
import { webhookRouter } from "./modules/webhooks/webhook.routes.js";
import { transferRouter } from "./modules/transfers/transfer.routes.js";
import { escrowRouter } from "./modules/escrows/escrow.routes.js";
import { createRateLimiter } from "./middlewares/rate-limit.middleware.js";
import { TransferController } from "./modules/transfers/transfer.controller.js";

export const app = express();

app.use(helmet());
app.use(cors());
app.use(
  express.json({
    verify: (req, _res, buf) => {
      (req as typeof req & { rawBody: Buffer }).rawBody = buf;
    },
  }),
);

app.get("/health", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    await redis.ping();
    res.status(200).json({ status: "ok", db: "up", redis: "up" });
  } catch (error) {
    res
      .status(503)
      .json({ status: "error", message: "Dependency check failed" });
  }
});
app.use("/api/v1/webhooks", webhookRouter);
app.use("/api/v1/wallets", walletRouter);
app.use("/api/v1/transfers", transferRouter);
app.use(
  "/api/v1/auth",
  createRateLimiter({ keyPrefix: "auth", windowSeconds: 60, maxRequests: 10 }),
  authRouter,
);
app.use("/api/v1/escrows", escrowRouter);
// Must be mounted LAST
app.use(ErrorHandler);
