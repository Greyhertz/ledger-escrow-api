import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, WalletType } from "../src/generated/prisma/client.js";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter });

async function main() {
  const systemWalletTypes: WalletType[] = [
    WalletType.SYSTEM_SETTLEMENT,
    WalletType.SYSTEM_ESCROW,
    WalletType.SYSTEM_FEES,
  ];

  // TODO: Write your code here!
  // For each type in systemWalletTypes:
  // 1. Check if a wallet already exists where userId is null, type matches, and currency is "NGN"
  // 2. If it doesn't exist, create it with balance: 0n
  // 3. Log whether it was created or already existed

  const existingWallets = await prisma.wallet.findMany({
    where: {
      userId: null,
      type: { in: systemWalletTypes },
      currency: "NGN",
    },
  });

  for (const type of systemWalletTypes) {
    const existingWallet = existingWallets.find((w) => w.type === type);
    if (!existingWallet) {
      await prisma.wallet.create({
        data: {
          userId: null,
          type,
          currency: "NGN",
          balance: 0n,
        },
      });
      console.log(`Wallet created for type: ${type}`);
    } else {
      console.log(`Wallet already exists for type: ${type}`);
    }
  }
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });