// src/modules/auth/auth.controller.ts
import { Request, Response } from "express";
import { registerSchema, loginSchema } from "./auth.schema.js";
import { AuthService } from "./auth.service.js";

export class AuthController {
  static async register(req: Request, res: Response) {
    // TODO:
    const data = registerSchema.parse(req.body);
    const result = await AuthService.register(data);
    return res.status(201).json({ status: "success", data: result });
  }

  static async login(req: Request, res: Response) {
    // TODO: validate with loginSchema, call AuthService.login, return 200
    const data = loginSchema.parse(req.body ?? {});
    const result = await AuthService.login(data);
    return res.status(200).json({ status: "success", data: result });
  }
}
