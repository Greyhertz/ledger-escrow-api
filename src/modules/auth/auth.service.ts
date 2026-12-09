import { prisma } from "../../config/prisma.js";
import bcrypt from "bcryptjs";
import { WalletType } from "../../generated/prisma/enums.js";
import { AppError } from "../../utils/app-error.js";
import jwt from "jsonwebtoken";
import { env } from "../../config/env.js";
import {
  registerSchema,
  loginSchema,
  RegisterInput,
  LoginInput,
} from "./auth.schema.js";

export class AuthService {
  static async register(input: RegisterInput) {
    const existingUser = await prisma.user.findUnique({
      where: {
        email: input.email.trim().toLowerCase(),
      },
      select: {
        id: true,
      },
    });
    if (existingUser) {
      throw new AppError(409, "Email already in use");
    }

    const passwordHash = await bcrypt.hash(input.password, 12);

    return prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          fullName: input.fullName.trim(),
          email: input.email.trim().toLowerCase(),
          passwordHash,
          wallets: {
            create: {
              type: WalletType.USER,
            },
          },
        },
        select: {
          id: true,
          email: true,
          fullName: true,
          wallets: {
            select: {
              id: true,
              balance: true,
              currency: true,
              type: true,
            },
          },
        },
      });

      const wallet = user.wallets[0];

      return {
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
        },
        wallet: {
          ...wallet,
          balance: wallet.balance.toString(),
        },
        token: AuthService.generateToken(user.id),
      };
    });
  }

  static async login(input: LoginInput) {
    const user = await prisma.user.findUnique({
      where: {
        email: input.email.trim().toLowerCase(),
      },
    });
    if (!user) {
      throw new AppError(401, "Invalid email or password");
    }
    const isMatch =
      (await bcrypt.compare(input.password, user.passwordHash)) &&
      user.email.trim().toLowerCase() === input.email.trim().toLowerCase();
    if (!isMatch) {
      throw new AppError(401, "Invalid email or password");
    }

    return {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
      },
      token: AuthService.generateToken(user.id),
    };
  }
  static generateToken(userId: string) {
    if (!env.JWT_SECRET) {
      throw new AppError(500, "JWT_SECRET is not configured");
    }

    return jwt.sign(
      {
        // TODO: include a role or token-purpose claim?
        sub: userId, // Unique user ID from your database
      },
      env.JWT_SECRET,
      {
         expiresIn: '1h' 
      },
    );
  }
}
