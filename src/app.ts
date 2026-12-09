import express from "express";
import cors from "cors";
import helmet from "helmet";
import { prisma } from "./config/prisma.js";
import { redis } from "./config/redis.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { ErrorHandler } from "./middlewares/errors.middleware.js";

export const app = express();

app.use(helmet());
app.use(cors());
app.use(express.json());

app.get("/health", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    await redis.ping();
    res.status(200).json({ status: "ok", db: "up", redis: "up" });
  } catch (error) {
    res.status(503).json({ status: "error", message: "Dependency check failed" });
  }
});

app.use("/api/v1/auth", authRouter);

// Must be mounted LAST
app.use(ErrorHandler);