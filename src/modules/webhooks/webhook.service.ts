// src/modules/webhooks/webhook.service.ts
import { prisma } from "../../config/prisma.js";
import {
  EntryDirection,
  TransactionStatus,
  TransactionType,
  WalletType,
} from "../../generated/prisma/enums.js";
import { AppError } from "../../utils/app-error.js";

export interface PaystackDepositInput {
  reference: string;
  amountKobo: number;
  email: string;
  currency: string;
}

// Fill in the 5 TODOs (idempotency check on reference, find user + SYSTEM_SETTLEMENT, FOR UPDATE row lock, update balances + create Transaction + 2 LedgerEntry rows).

export class WebhookService {
  static async processPaystackDeposit(input: PaystackDepositInput) {
    return prisma.$transaction(async (tx) => {
      const amount = BigInt(input.amountKobo);
      // TODO 1: Idempotency check
      // Check if a transaction with `reference: input.reference` already exists using tx.transaction.findUnique.

      const existing = await tx.transaction.findUnique({
        where: { reference: input.reference },
      });
      // If it exists, return { alreadyProcessed: true, reference: input.reference } immediately.
      if (existing) {
        return { alreadyProcessed: true, reference: input.reference };
      }
      // TODO 2: Find the user's NGN USER wallet AND the SYSTEM_SETTLEMENT wallet
      // Hint for user wallet:
      // const user = await tx.user.findUnique({
      //   where: { email: input.email },
      //   include: {
      //     wallets: { where: { currency: input.currency, type: WalletType.USER } },
      //   },
      // });
      const user = await tx.user.findUnique({
        where: { email: input.email },
        include: {
          wallets: {
            where: { currency: input.currency, type: WalletType.USER },
          },
        },
      });
      const userWallet = user?.wallets[0];
      // If !userWallet -> throw new AppError(404, "User wallet not found");
      if (!userWallet) {
        throw new AppError(404, "User wallet not found");
      }
      // Hint for system wallet:
      const settlementWallet = await tx.wallet.findFirst({
        where: {
          userId: null,
          type: WalletType.SYSTEM_SETTLEMENT,
          currency: input.currency,
        },
      });
      // If !settlementWallet -> throw new AppError(500, "System settlement wallet not seeded");
      if (!settlementWallet) {
        throw new AppError(500, "System settlement wallet not seeded");
      }
      // 3. Deadlock-safe row locking (lock both rows in deterministic ID order)
      const sortedIds = [settlementWallet.id, userWallet.id].sort();
      const lockedRows = await tx.$queryRaw<
        Array<{ id: string; balance: bigint | string }>
      >`
        SELECT id, balance FROM wallets
        WHERE id IN (${sortedIds[0]}, ${sortedIds[1]})
        ORDER BY id ASC
        FOR UPDATE
      `;

      const balanceMap = new Map(
        lockedRows.map((row) => [row.id, BigInt(row.balance)]),
      );

      const currentSettlementBalance = balanceMap.get(settlementWallet.id);
      const currentUserBalance = balanceMap.get(userWallet.id);

      if (
        currentSettlementBalance === undefined ||
        currentUserBalance === undefined
      ) {
        throw new AppError(500, "Failed to lock wallets");
      }

      // TODO 4: Calculate new balances
      // Calculate balances using bigint arithmetic
      const newSettlementBalance = currentSettlementBalance - amount;

      const newUserBalance = currentUserBalance + amount;

      // Reject zero or negative deposits
      if (amount <= 0n) throw new AppError(400, "Amount must be positive");

      // TODO 5: Create the Transaction record (type: TransactionType.DEPOSIT, status: TransactionStatus.COMPLETED)

      const transaction = await tx.transaction.create({
        data: {
          reference: input.reference,
          type: TransactionType.DEPOSIT,
          status: TransactionStatus.COMPLETED,
          description: `Paystack deposit (${input.email})`,
          metadata: {
            email: input.email,
            amountKobo: input.amountKobo,
            currency: input.currency,
          },
        },
      });

      // TODO 6: Update BOTH wallets with their new balances (tx.wallet.update)
      await tx.wallet.update({
        where: { id: userWallet.id },
        data: { balance: newUserBalance },
      });

      await tx.wallet.update({
        where: { id: settlementWallet.id },
        data: { balance: newSettlementBalance },
      });

      // TODO 7: Create 2 LedgerEntry rows (tx.ledgerEntry.createMany)
      // - Entry 1: settlementWallet.id, direction: EntryDirection.DEBIT, amount, balanceAfter: newSettlementBalance

      await tx.ledgerEntry.createMany({
        data: [
          {
            transactionId: transaction.id,
            walletId: settlementWallet.id,
            direction: EntryDirection.DEBIT,
            amount,
            balanceAfter: newSettlementBalance,
          },
          {
            transactionId: transaction.id,
            walletId: userWallet.id,
            direction: EntryDirection.CREDIT,
            amount,
            balanceAfter: newUserBalance,
          },
        ],
      });

      // - Entry 2: userWallet.id, direction: EntryDirection.CREDIT, amount, balanceAfter: newUserBalance

      return {
        alreadyProcessed: false,
        reference: input.reference,
        newBalance: newUserBalance.toString(),
      };
    });
  }
}
