import express from "express";
import cors from "cors";
import helmet from "helmet";
import { prisma } from "./config/prisma.js";
import { redis } from "./config/redis.js";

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
    res
      .status(503)
      .json({ status: "error", message: "Dependency check failed" });
  }
});
