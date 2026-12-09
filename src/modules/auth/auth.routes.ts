// src/modules/auth/auth.routes.ts
import { Router } from "express";
import { AuthController } from "./auth.controller.js";

export const authRouter = Router();

authRouter.post("/register", AuthController.register);
authRouter.post("/login", AuthController.login);
// TODO: wire POST /register and POST /login to AuthController