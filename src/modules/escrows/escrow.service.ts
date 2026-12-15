import { randomUUID } from "node:crypto";
import { prisma } from "../../config/prisma.js";
import {
  EntryDirection,
  EscrowStatus,
  TransactionStatus,
  TransactionType,
  WalletType,
} from "../../generated/prisma/enums.js";
import { AppError } from "../../utils/app-error.js";
import { CreateEscrowInput } from "./escrows.schema.js";
export class EscrowService {
  static async createEscrow(buyerId: string, input: CreateEscrowInput) {
    const amount = BigInt(input.amountKobo);

    return prisma.$transaction(async (tx) => {
      // TODO 1: Find seller by email (`404` if not found)
      // Reject if seller.id === buyerId (`400 Cannot create escrow with yourself`)
      const seller = await tx.user.findUnique({
        where: { email: input.sellerEmail },
        include: {
          wallets: {
            where: {
              type: WalletType.USER,
              currency: "NGN",
            },
          },
        },
      });

      //   const sellerWallet = seller?.wallets[0];

      if (!seller) {
        throw new AppError(404, "Seller not found");
      }

      if (seller.id === buyerId)
        throw new AppError(400, "Cannot create escrow with yourself");

      // TODO 2: Find buyer's NGN USER wallet AND the NGN SYSTEM_ESCROW wallet (`userId: null`)
      const buyer = await tx.wallet.findFirst({
        where: {
          userId: buyerId,
          type: WalletType.USER,
          currency: "NGN",
        },
      });

      const buyerWallet = buyer;

      if (!buyer || !buyerWallet) {
        throw new AppError(404, "user not found");
      }

      const escorow = await tx.wallet.findFirst({
        where: {
          userId: null,
          type: WalletType.SYSTEM_ESCROW,
          currency: "NGN",
        },
      });

      const escrowWallet = escorow;
      if (!escrowWallet) throw new AppError(404, "Escrow wallet not found");
      // TODO 3: Lock [buyerWallet.id, escrowWallet.id].sort() with ORDER BY id ASC FOR UPDATE
      const sortedIds = [buyerWallet.id, escrowWallet?.id].sort();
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
      // TODO 4: Verify buyerBalance >= amount (`400 Insufficient balance`)
      const buyerBalance = balanceMap.get(buyerWallet.id);
      const escrowBalance = balanceMap.get(escrowWallet.id);
      if (buyerBalance === undefined || escrowBalance === undefined)
        throw new AppError(500, "Failed to lock wallets");
      if (buyerBalance < amount)
        throw new AppError(400, "Insufficient balance");

      // TODO 5: Double-entry:
      // - Create Transaction (`ESC_${randomUUID()}`, type: TransactionType.ESCROW_LOCK)
      // - Update buyerWallet (buyerBalance - amount) & escrowWallet (escrowBalance + amount)
      // - Create 2 LedgerEntry rows (DEBIT buyerWallet, CREDIT escrowWallet)

      const transaction = await tx.transaction.create({
        data: {
          reference: `ESC_${randomUUID()}`,
          type: TransactionType.ESCROW_LOCK,
          description: input.description,
        },
      });

      const newBuyerWallet = buyerBalance - amount;
      const newEscrowWallet = escrowBalance - amount;

      await tx.ledgerEntry.createMany({
        data: [
          {
            transactionId: transaction.id,
            walletId: buyerWallet.id,
            direction: EntryDirection.DEBIT,
            balanceAfter: newBuyerWallet,
            amount,
          },
          {
            transactionId: transaction.id,
            walletId: escrowWallet.id,
            direction: EntryDirection.CREDIT,
            balanceAfter: newEscrowWallet,
            amount,
          },
        ],
      });

      await tx.wallet.update({
        where: { id: buyerWallet.id },
        data: { balance: newBuyerWallet },
      });

      await tx.wallet.update({
        where: { id: escrowWallet.id },
        data: { balance: newEscrowWallet },
      });

      // TODO 6: Create Escrow row (`status: EscrowStatus.HELD`, `lockTxId: transaction.id`, ...)
      // Return escrow with `amount: escrow.amount.toString()`

      const escrow = await tx.escrow.create({
        data: {
          status: EscrowStatus.HELD,
          lockTxId: transaction.id,
          amount,
          description: input.description,
          buyer: { connect: { id: buyerId } },
          seller: { connect: { id: seller.id } },
        },
      });

      return { ...escrow, amount: escrow.amount.toString() };
    });
  }

  static async releaseEscrow(escrowId: string, actorUserId: string) {
    return EscrowService.settleEscrow(escrowId, actorUserId, "RELEASE");
  }

  static async refundEscrow(escrowId: string, actorUserId: string) {
    return EscrowService.settleEscrow(escrowId, actorUserId, "REFUND");
  }

  // Shared settlement helper (notice Release and Refund follow the exact same safe pattern!)
  private static async settleEscrow(
    escrowId: string,
    actorUserId: string,
    action: "RELEASE" | "REFUND",
  ) {
    return prisma.$transaction(async (tx) => {
      // 1. Lock the escrow row FIRST so concurrent release/refund calls cannot double-settle!
      const lockedEscrows = await tx.$queryRaw<
        Array<{
          id: string;
          buyer_id: string;
          seller_id: string;
          amount: bigint | string;
          currency: string;
          status: EscrowStatus;
        }>
      >`
        SELECT id, buyer_id, seller_id, amount, currency, status
        FROM escrows
        WHERE id = ${escrowId}
        FOR UPDATE
      `;

      const escrow = lockedEscrows[0];
      if (!escrow) throw new AppError(404, "Escrow not found");

      // TODO A (Authorization):
      // - If action === "RELEASE" and actorUserId !== escrow.buyer_id -> throw new AppError(403, "Only the buyer can release escrow");
      if (action === "RELEASE" && actorUserId !== escrow.buyer_id)
        throw new AppError(403, "Only the buyer can release escrow");
      // - If action === "REFUND"  and actorUserId !== escrow.seller_id -> throw new AppError(403, "Only the seller can refund escrow");
      if (action === "REFUND" && actorUserId !== escrow.seller_id)
        throw new AppError(403, "Only seller can refund escrow");
      // TODO B (State-machine check):
      // - If escrow.status !== EscrowStatus.HELD -> throw new AppError(400, `Escrow is already ${escrow.status}`);
      if (escrow.status !== EscrowStatus.HELD)
        throw new AppError(400, `Escrow is already ${escrow.status}`);

      // TODO C: Convert amount = BigInt(escrow.amount).
      const amount = BigInt(escrow.amount);
      // Determine recipientUserId: action === "RELEASE" ? escrow.seller_id : escrow.buyer_id
      const recipientUserId =
        action === "RELEASE" ? escrow.seller_id : escrow.buyer_id;
      // TODO D: Find SYSTEM_ESCROW wallet AND recipient's USER wallet (currency: escrow.currency)
      const recipientWallet = await tx.wallet.findFirst({
        where: {
          userId: recipientUserId,
          type: WalletType.USER,
          currency: escrow.currency,
        },
      });

      // const recipientWallet = recipient?.wallets[0];
      if (!recipientWallet) throw new AppError(404, "not found");
      const escorow = await tx.wallet.findFirst({
        where: {
          userId: null,
          type: WalletType.SYSTEM_ESCROW,
          currency: escrow.currency,
        },
      });

      const escrowWallet = escorow;

      if (!escrowWallet) throw new AppError(404, " Escrow wallet not found");
      // Lock [escrowWallet.id, recipientWallet.id].sort() with ORDER BY id ASC FOR UPDATE
      const sortedIds = [escrowWallet.id, recipientWallet?.id].sort();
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

      const recipientBalance = balanceMap.get(recipientWallet.id);
      const escrowBalance = balanceMap.get(escrowWallet.id);
      if (recipientBalance === undefined || escrowBalance === undefined)
        throw new AppError(500, "Failed to lock wallets");
      // TODO E: Double-entry settlement:
      // - newEscrowBalance = escrowBalance - amount
      const newEscrowWallet = escrowBalance - amount;
      const newRecipientWallet = recipientBalance + amount;
      // - Create Transaction (type: ESCROW_RELEASE or ESCROW_REFUND, reference: `ESC_SET_${randomUUID()}`)

      const transaction = await tx.transaction.create({
        data: {
          reference: `ESC_SET_${randomUUID()}`,
          type:
            action === "RELEASE"
              ? TransactionType.ESCROW_RELEASE
              : TransactionType.ESCROW_REFUND,
          status: TransactionStatus.COMPLETED,
        },
      });
      // - Update both wallets
      // - Create 2 LedgerEntry rows (DEBIT escrowWallet, CREDIT recipientWallet)
      // - Update Escrow: status -> RELEASED (or REFUNDED), settlementTxId -> transaction.id

      await tx.ledgerEntry.createMany({
        data: [
          {
            transactionId: transaction.id,
            walletId: escrowWallet.id,
            direction: EntryDirection.DEBIT,
            balanceAfter: newEscrowWallet,
            amount,
          },
          {
            transactionId: transaction.id,
            walletId: recipientWallet.id,
            direction: EntryDirection.CREDIT,
            balanceAfter: newRecipientWallet,
            amount,
          },
        ],
      });

      await tx.wallet.update({
        where: { id: escrowWallet.id },
        data: { balance: newEscrowWallet },
      });

      await tx.wallet.update({
        where: { id: recipientWallet.id },
        data: { balance: newRecipientWallet },
      });

      const updatedEscrow = await tx.escrow.update({
        where: { id: escrow.id },
        data: {
          status:
            action === "RELEASE"
              ? EscrowStatus.RELEASED
              : EscrowStatus.REFUNDED,
          settlementTxId: transaction.id,
        },
      });
      return {
        ...updatedEscrow,
        amount: updatedEscrow.amount.toString(),
      };

      // Return updated escrow with `amount: amount.toString()`
    });
  }
}
