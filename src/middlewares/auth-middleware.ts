import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { AppError } from "../utils/app-error.js";

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;

  // TODO 1: Check authHeader exists and starts with "Bearer "
  // If not -> throw new AppError(401, "Missing or invalid authorization header");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new AppError(401, "Missing or invalid authorization header");
  }
  // TODO 2: Extract token string after "Bearer "
  const token = authHeader.slice(7).trim();
  // TODO 3: Verify token inside try/catch using jwt.verify(token, env.JWT_SECRET)
  try {
     jwt.verify(token, env.JWT_SECRET)
  } catch (error) {
    throw new AppError(401, "Invalid or expired token");
  }
  // Remember: if jwt.verify throws (expired or tampered token), catch it and throw new AppError(401, "Invalid or expired token")!
  // (Otherwise Express will treat JsonWebTokenError as a 500 error!)

  // TODO 4: Check payload is an object with typeof payload.sub === "string"
  const payload = jwt.verify(token, env.JWT_SECRET) as { sub: string };
  if (typeof payload.sub !== "string") {
    throw new AppError(401, "Invalid token payload");
  }
  // Set req.user = { id: payload.sub };
  req.user = { id: payload.sub };
  // Call next();
  next();
}
