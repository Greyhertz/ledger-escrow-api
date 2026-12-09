import { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { Prisma } from "../generated/prisma/client.js";
import { AppError } from "../utils/app-error.js";
import { logger } from "../utils/logger.js";

export function ErrorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      status: "fail",
      message: err.issues.map((i) => i.message).join(", "),
      errors: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      status: "fail",
      message: err.message,
    });
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
    return res.status(409).json({
      status: "fail",
      message: "Resource already exists",
    });
  }

  logger.error({ err }, "Unhandled error");
  return res.status(500).json({
    status: "error",
    message: "Internal server error",
  });
}