// import { prisma } from "../../config/prisma.js";
// import { WalletType } from "../../generated/prisma/enums.js";

import { prisma } from "../../config/prisma.js";
import { WalletType } from "../../generated/prisma/enums.js";
import { AppError } from "../../utils/app-error.js";

// import { AppError } from "../../utils/app-error.js";
export class WalletService {
  static async getUserWallet(userId: string) {
    // TODO: Use prisma.wallet.findUnique with userId_currency_type: { userId, currency: "NGN", type: WalletType.USER }
    const wallet = await prisma.wallet.findUnique({
      where: {
        userId_currency_type: {
          userId,
          currency: "NGN",
          type: WalletType.USER,
        },
      },
    });
    // If !wallet -> throw new AppError(404, "Wallet not found");
    if (!wallet) {
      throw new AppError(404, "Wallet not found");
    }
    // Return { id, currency, type, balance: wallet.balance.toString() }
    return {
      id: wallet.id,
      currency: wallet.currency,
      type: wallet.type,
      balance: wallet.balance.toString(),
    };
  }

  static async getUserLedger(userId: string, page: number, limit: number) {
    // TODO:
    // 1. Find the user's wallet (get its id)
    const wallet = await WalletService.getUserWallet(userId);
    // 2. Calculate skip = (page - 1) * limit
    const skip = (page - 1) * limit;
    // 3. Query prisma.ledgerEntry.findMany({ where: { walletId }, orderBy: { createdAt: "desc" }, skip, take: limit, include: { transaction: { select: { reference: true, type: true, status: true, description: true } } } })
    const [entries, total] = await Promise.all([
      prisma.ledgerEntry.findMany({
        where: { walletId: wallet.id },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        include: {
          transaction: {
            select: {
              reference: true,
              type: true,
              status: true,
              description: true,
            },
          },
        },
      }),
      prisma.ledgerEntry.count({
        where: { walletId: wallet.id },
      }),
    ]);

    // 4. Map entries so amount & balanceAfter are .toString()
    const formattedEntries = entries.map((entry) => ({
      ...entry,
      amount: entry.amount.toString(),
      balanceAfter: entry.balanceAfter.toString(),
    }));

    // 5. Return { entries, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } }
    return {
      entries: formattedEntries,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }
}
