// src/middlewares/rate-limit.middleware.ts
import { NextFunction, Request, Response } from "express";
import { env } from "../config/env.js";
import { redis } from "../config/redis.js";
import { AppError } from "../utils/app-error.js";

interface RateLimitOptions {
  keyPrefix: string;
  windowSeconds: number;
  maxRequests: number;
}

export function createRateLimiter(options: RateLimitOptions) {
  return async (req: Request, res: Response, next: NextFunction) => {
    // Skip in test env so our 10-way Vitest concurrency blast doesn't hit 429
    if (env.NODE_ENV === "test") return next();

    // TODO 1: Build a unique Redis key using `options.keyPrefix` and `req.user?.id ?? req.ip ?? "unknown"`
    // Example: `ratelimit:${options.keyPrefix}:${identifier}`
    const identifier = req.user?.id ?? req.ip ?? "unknown";
    const key = `ratelimit:${options.keyPrefix}:${identifier}`;
    // TODO 2: Atomically increment the counter and check its TTL using a Redis pipeline:
    const results = await redis.multi().incr(key).ttl(key).exec();
    const count = Number(results?.[0]?.[1] ?? 0);
    const ttl = Number(results?.[1]?.[1] ?? -1);

    // TODO 3: If ttl === -1 (first request in window, or missing TTL), call:
    // await redis.expire(key, options.windowSeconds);
    if (ttl === -1) await redis.expire(key, options.windowSeconds);
    // TODO 4: Set helpful HTTP headers on `res`:
    // res.setHeader("X-RateLimit-Limit", options.maxRequests);
    // res.setHeader("X-RateLimit-Remaining", Math.max(0, options.maxRequests - count));

    res.setHeader("X-RateLimit-Limit", options.maxRequests);
    res.setHeader(
      "X-RateLimit-Remaining",
      Math.max(0, options.maxRequests - count),
    );
    // TODO 5: If count > options.maxRequests, throw new AppError(429, "Too many requests, please try again later");
    if (count > options.maxRequests)
      throw new AppError(429, "Too many requests, please try again later");
    next();
  };
}
