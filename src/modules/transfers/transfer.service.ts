import { createHash, randomUUID } from "node:crypto";
import { prisma } from "../../config/prisma.js";
import {
  EntryDirection,
  TransactionStatus,
  TransactionType,
  WalletType,
} from "../../generated/prisma/enums.js";
import { AppError } from "../../utils/app-error.js";
import { CreateTransferInput } from "./transfer.schema.js";

interface TransferParams extends CreateTransferInput {
  senderId: string;
  idempotencyKey: string;
}

export class TransferService {
  static async transfer(params: TransferParams) {
    const amount = BigInt(params.amountKobo);

    // Deterministic SHA-256 hash of the request payload (to detect key reuse with changed params)
    const requestHash = createHash("sha256")
      .update(
        JSON.stringify({
          recipientEmail: params.recipientEmail,
          amountKobo: params.amountKobo,
          description: params.description ?? "",
        }),
      )
      .digest("hex");

    return prisma.$transaction(async (tx) => {
      // TODO 1: Idempotency check inside the transaction
      // Query tx.idempotencyRecord.findUnique({ where: { key_userId: { key: params.idempotencyKey, userId: params.senderId } } })
      const existing = await tx.idempotencyRecord.findUnique({
        where: {
          key_userId: { key: params.idempotencyKey, userId: params.senderId },
        },
      });
      // - If found AND existing.requestHash !== requestHash -> throw new AppError(409, "Idempotency-Key reused with different payload");
      if (existing && existing.requestHash !== requestHash) {
        throw new AppError(
          409,
          "Idempotency-Key reused with different payload",
        );
      }
      // - If found AND existing.requestHash === requestHash -> return { statusCode: existing.responseStatus, body: existing.responseBody };
      else if (existing && existing.requestHash === requestHash) {
        return {
          statusCode: existing.responseStatus,
          body: existing.responseBody,
        };
      }

      // TODO 2: Find sender's NGN USER wallet AND recipient user (with their NGN USER wallet)
      const sender = await tx.wallet.findFirst({
        where: {
          userId: params.senderId,
          type: WalletType.USER,
          currency: "NGN",
        },
      });
      if (!sender) {
        throw new AppError(404, "Sender wallet not found");
      }

      const senderWallet = sender;

      const recipient = await tx.user.findUnique({
        where: { email: params.recipientEmail },
        include: {
          wallets: {
            where: {
              type: WalletType.USER,
              currency: "NGN",
            },
          },
        },
      });

      const recipientWallet = recipient?.wallets[0];

      // - If recipient not found or has no wallet -> throw new AppError(404, "Recipient not found");
      if (!recipient || !recipientWallet) {
        throw new AppError(404, "Recipient not found");
      }

      // - If recipient.id === params.senderId -> throw new AppError(400, "Cannot transfer to your own wallet");

      if (recipient.id === params.senderId) {
        throw new AppError(400, "Bad Request, not 404 Not Found");
      }
      // TODO 3: Lock BOTH wallets in sorted ID order (`ORDER BY id ASC FOR UPDATE`)
      // (Exact same pattern you used in WebhookService!)
      const sortedIds = [senderWallet.id, recipientWallet?.id].sort();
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

      // TODO 4: Verify senderBalance >= amount!
      const senderBalance = balanceMap.get(senderWallet.id);

      const recipientBalance = balanceMap.get(recipientWallet?.id);
      if (senderBalance === undefined || recipientBalance === undefined)
        throw new AppError(500, "Failed to lock wallets");
      // If senderBalance < amount -> throw new AppError(400, "Insufficient balance");
      if (senderBalance < amount) {
        throw new AppError(400, "Insufficient balance");
      }

      // TODO 5: Compute newSenderBalance = senderBalance - amount and newRecipientBalance = recipientBalance + amount
      const newSenderBalance = senderBalance - amount;
      const newRecipientBalance = amount;
      // TODO 6:
      // - Create Transaction (reference: `TRF_${randomUUID()}`, type: TransactionType.TRANSFER, status: TransactionStatus.COMPLETED)

      const transaction = await tx.transaction.create({
        data: {
          reference: `TRF_${randomUUID()}`,
          type: TransactionType.TRANSFER,
          status: TransactionStatus.COMPLETED,
          description:
            params.description ?? `Transfer to ${params.recipientEmail}`,
        },
      });

      // - Update both wallets' balances
      // - Create 2 LedgerEntry rows (DEBIT sender with newSenderBalance, CREDIT recipient with newRecipientBalance)

      const legendRows = await tx.ledgerEntry.createMany({
        data: [
          {
            transactionId: transaction.id,
            walletId: senderWallet.id,
            amount,
            direction: EntryDirection.DEBIT,
            balanceAfter: newSenderBalance,
          },
          {
            transactionId: transaction.id,
            walletId: recipientWallet.id,
            direction: EntryDirection.CREDIT,
            balanceAfter: newRecipientBalance,
            amount,
          },
        ],
      });

      await tx.wallet.update({
        where: { id: senderWallet.id },
        data: { balance: newSenderBalance },
      });
      await tx.wallet.update({
        where: { id: recipientWallet.id },
        data: { balance: newRecipientBalance },
      });
      const responseBody = {
        reference: transaction.reference,
        amountKobo: amount.toString(),
        recipientEmail: params.recipientEmail,
        senderNewBalance: newSenderBalance.toString(),
      };

      // TODO 7: Save IdempotencyRecord inside the SAME transaction!
      // Note: responseBody must contain only JSON-safe strings (no BigInts!)
      await tx.idempotencyRecord.create({
        data: {
          key: params.idempotencyKey,
          userId: params.senderId,
          requestPath: "/api/v1/transfers",
          requestHash,
          responseStatus: 201,
          responseBody,
        },
      });

      return { statusCode: 201, body: responseBody };
    });
  }
}
