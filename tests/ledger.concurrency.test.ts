import { createHmac } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../src/app.js";
import { env } from "../src/config/env.js";
import { prisma } from "../src/config/prisma.js";
import { redis } from "../src/config/redis.js";
import { WalletType } from "../src/generated/prisma/enums.js";

function signPaystack(payload: object): string {
  return createHmac("sha512", env.PAYSTACK_SECRET_KEY)
    .update(JSON.stringify(payload))
    .digest("hex");
}

async function registerUser(
  email: string,
  fullName: string,
  password: string,
  confirmPassword: string,
) {
  const res = await request(app).post("/api/v1/auth/register").send({
    email,
    fullName,
    password,
    confirmPassword,
  });
  return res.body.data as {
    user: { id: string; email: string };
    wallet: { id: string };
    token: string;
  };
}

describe("Ledger & Escrow Concurrency Suite", () => {
  beforeAll(async () => {
    // Ensure the 3 system wallets exist in the test DB
    for (const type of [
      WalletType.SYSTEM_SETTLEMENT,
      WalletType.SYSTEM_ESCROW,
      WalletType.SYSTEM_FEES,
    ]) {
      const exists = await prisma.wallet.findFirst({
        where: { userId: null, type, currency: "NGN" },
      });
      if (!exists) {
        await prisma.wallet.create({
          data: { userId: null, type, currency: "NGN", balance: 0n },
        });
      }
    }
  });

  beforeEach(async () => {
    // Reset user data cleanly before each test
    await prisma.idempotencyRecord.deleteMany();
    await prisma.escrow.deleteMany();
    await prisma.ledgerEntry.deleteMany();
    await prisma.transaction.deleteMany();
    await prisma.wallet.deleteMany({ where: { type: WalletType.USER } });
    await prisma.user.deleteMany();
    await prisma.wallet.updateMany({
      where: { userId: null },
      data: { balance: 0n },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await redis.quit();
  });

  it("1. Credits deposit via Paystack webhook once and ignores duplicate retries", async () => {
    // TODO:
    // 1. Register Alice

    const alice = await registerUser(
      "alicedo123@gmail.com",
      "Alice Donovan",
      "@AliceDonovan123",
      "@AliceDonovan123",
    );

    expect(alice.user.email).toBe("alicedo123@gmail.com");
    expect(alice.wallet.id).toBeTruthy();
    expect(alice.token).toBeTruthy();

    const aliceToken = alice.token;

    // 2. Build charge.success payload for 100000 kobo with reference "TEST_DEP_001"
    const payload = {
      event: "charge.success",
      data: {
        reference: "TEST_DEP_001",
        amount: 100000,
        currency: "NGN",
        customer: {
          email: alice.user.email,
        },
      },
    };
    // 3. Sign with signPaystack(payload)
    const signature = signPaystack(payload);
    // 4. Send POST /api/v1/webhooks/paystack twice sequentially with header "x-paystack-signature"
    const firstRequest = await request(app)
      .post("/api/v1/webhooks/paystack")
      .set("x-paystack-signature", signature)
      .send(payload);

    const secondRequest = await request(app)
      .post("/api/v1/webhooks/paystack")
      .set("x-paystack-signature", signature)
      .send(payload);

    // 5. Assert 1st has alreadyProcessed === false, 2nd has alreadyProcessed === true
    expect(firstRequest.body.data.alreadyProcessed).toBe(false);
    expect(secondRequest.body.data.alreadyProcessed).toBe(true);
    // 6. Assert GET /api/v1/wallets/me returns balance === "100000"
    // const wallet = await request(app).GET("/api/v1/wallets/me")
    const wallet = await request(app)
      .get("/api/v1/wallets/me")
      .set("Authorization", `Bearer ${aliceToken}`);

    expect(wallet.body.data.balance).toBe("100000");
  });

  it("2. Prevents overdraft under 10 concurrent transfers (SELECT ... FOR UPDATE)", async () => {
    // TODO:
    // 1. Register Alice & Bob, and fund Alice with 100000 kobo via webhook
    const alice = await registerUser(
      "alicedo123@gmail.com",
      "Alice Donovan",
      "@AliceDonovan123",
      "@AliceDonovan123",
    );

    expect(alice.user.email).toBe("alicedo123@gmail.com");
    expect(alice.wallet.id).toBeTruthy();
    expect(alice.token).toBeTruthy();

    const bob = await registerUser(
      "bobrog123@gmail.com",
      "Bob Rogers",
      "bobRo123",
      "bobRo123",
    );

    expect(bob.user.email).toBe("bobrog123@gmail.com");
    expect(bob.wallet.id).toBeTruthy();
    expect(bob.token).toBeTruthy();

    const aliceToken = alice.token;
    const bobToken = bob.token;
    const payload = {
      event: "charge.success",
      data: {
        reference: "TEST_DEP_002",
        amount: 100000,
        currency: "NGN",
        customer: {
          email: alice.user.email,
        },
      },
    };

    const signature = signPaystack(payload);

    const deposit = await request(app)
      .post("/api/v1/webhooks/paystack")
      .set("x-paystack-signature", signature)
      .send(payload);

    expect(deposit.status).toBe(200);
    expect(deposit.body.data.alreadyProcessed).toBe(false);

    // 2. Fire 10 parallel POST /api/v1/transfers using Promise.all(...)\
    //    Each sending 60000 kobo to Bob with a UNIQUE "Idempotency-Key" (`race-${i}`)
    // 3. Filter responses: expect 1 response with status 201, and 9 responses with status 400!
    // 4. Assert Alice's balance is "40000" and Bob's balance is "60000"

    const requests = Array.from({ length: 10 }, (_, i) => {
      return request(app)
        .post("/api/v1/transfers")
        .set("Authorization", `Bearer ${aliceToken}`)
        .set("Idempotency-Key", `race-${i + 8765}`)
        .send({
          recipientEmail: bob.user.email,
          amountKobo: 60000,
        });
    });

    const responses = await Promise.all(requests);

    const successes = responses.filter((response) => response.status === 201);
    const failures = responses.filter((response) => response.status === 400);

    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(9);

    const aliceBalance = await request(app)
      .get("/api/v1/wallets/me")
      .set("Authorization", `Bearer ${aliceToken}`);

    const bobBalance = await request(app)
      .get("/api/v1/wallets/me")
      .set("Authorization", `Bearer ${bobToken}`);

    expect(aliceBalance.status).toBe(200);
    expect(aliceBalance.body.data.balance).toBe("40000");

    expect(bobBalance.status).toBe(200);
    expect(bobBalance.body.data.balance).toBe("60000");
  });

  it("3. Prevents double-release when 5 release requests hit concurrently", async () => {
    // TODO:
    // 1. Register Alice & Bob, fund Alice with 100000 kobo
    const alice = await registerUser(
      "alicedo123@gmail.com",
      "Alice Donovan",
      "@AliceDonovan123",
      "@AliceDonovan123",
    );

    expect(alice.user.email).toBe("alicedo123@gmail.com");
    expect(alice.wallet.id).toBeTruthy();
    expect(alice.token).toBeTruthy();

    const bob = await registerUser(
      "bobrog123@gmail.com",
      "Bob Rogers",
      "bobRo123",
      "bobRo123",
    );

    expect(bob.user.email).toBe("bobrog123@gmail.com");
    expect(bob.wallet.id).toBeTruthy();
    expect(bob.token).toBeTruthy();

    const aliceToken = alice.token;
    const bobToken = bob.token;

    const payload = {
      event: "charge.success",
      data: {
        reference: "TEST_DEP_003",
        amount: 100000,
        currency: "NGN",
        customer: {
          email: alice.user.email,
        },
      },
    };

    const signature = signPaystack(payload);

    const deposit = await request(app)
      .post("/api/v1/webhooks/paystack")
      .set("x-paystack-signature", signature)
      .send(payload);

    expect(deposit.status).toBe(200);
    expect(deposit.body.data.alreadyProcessed).toBe(false);

    // 2. Alice creates an escrow for 30000 kobo with sellerEmail: Bob's email

    const escrow = await request(app)
      .post("/api/v1/escrows")
      .set("Authorization", `Bearer ${aliceToken}`)
      .send({
        sellerEmail: bob.user.email,
        amountKobo: 30000,
        description: "Escrow test",
      });

    expect(escrow.status).toBe(201);

    const escrowId = escrow.body.data.id;
    // 3. Fire 5 parallel POST /api/v1/escrows/${escrowId}/release using Promise.all(...) as Alice
    const requests = Array.from({ length: 5 }, (_, i) => {
      return request(app)
        .post(`/api/v1/escrows/${escrowId}/release`)
        .set("Authorization", `Bearer ${aliceToken}`)
        .set("Idempotency-Key", `race-${i}`);
    });

    const response = await Promise.all(requests);

    // 4. Expect exactly 1 response with status 200 and 4 responses with status 400!

    const successes = response.filter((res) => res.status === 200);
    const failures = response.filter((res) => res.status === 400);
    // 5. Assert Alice has "70000" and Bob has "30000"
    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(4);

    const aliceBalance = await request(app)
      .get("/api/v1/wallets/me")
      .set("Authorization", `Bearer ${aliceToken}`);

    const bobBalance = await request(app)
      .get("/api/v1/wallets/me")
      .set("Authorization", `Bearer ${bobToken}`);

    expect(aliceBalance.status).toBe(200);
    expect(aliceBalance.body.data.balance).toBe("70000");

    expect(bobBalance.status).toBe(200);
    expect(bobBalance.body.data.balance).toBe("30000");
  });

  it("4. Preserves the global double-entry zero-sum invariant (SUM of all wallets === 0)", async () => {
    // TODO:
    // 1. Register Alice & Bob, deposit 200000 to Alice, transfer 50000 to Bob,
    //    create an escrow for 40000 (leave it HELD), create another for 20000 and release it.
    const alice = await registerUser(
      "alicedo123@gmail.com",
      "Alice Donovan",
      "@AliceDonovan123",
      "@AliceDonovan123",
    );

    expect(alice.user.email).toBe("alicedo123@gmail.com");
    expect(alice.wallet.id).toBeTruthy();
    expect(alice.token).toBeTruthy();

    const bob = await registerUser(
      "bobrog123@gmail.com",
      "Bob Rogers",
      "bobRo123",
      "bobRo123",
    );

    expect(bob.user.email).toBe("bobrog123@gmail.com");
    expect(bob.wallet.id).toBeTruthy();
    expect(bob.token).toBeTruthy();

    const aliceToken = alice.token;
    const bobToken = bob.token;

    const payload = {
      event: "charge.success",
      data: {
        reference: "TEST_DEP_004",
        amount: 200000,
        currency: "NGN",
        customer: {
          email: alice.user.email,
        },
      },
    };

    const signature = signPaystack(payload);

    const deposit = await request(app)
      .post("/api/v1/webhooks/paystack")
      .set("x-paystack-signature", signature)
      .send(payload);

    expect(deposit.status).toBe(200);
    expect(deposit.body.data.alreadyProcessed).toBe(false);

    const transfer = await request(app)
      .post("/api/v1/transfers")
      .set("Authorization", `Bearer ${aliceToken}`)
      .set("Idempotency-Key", "invariant-trf-01")
      .send({
        recipientEmail: bob.user.email,
        amountKobo: 50000,
      });

    expect(transfer.status).toBe(201);
    expect(transfer.body.data.amountKobo).toBe("50000");

    const firtsEscrow = await request(app)
      .post("/api/v1/escrows")
      .set("Authorization", `Bearer ${aliceToken}`)
      .send({
        sellerEmail: bob.user.email,
        amountKobo: 40000,
        description: "Escrow test",
      });

    // const firstEscrowId = firtsEscrow.body.data.id;

    // const held = await request(app)
    //   .post(`/api/v1/escrows/${firstEscrowId}/held`)
    //   .set("Authorization", `Bearer ${aliceToken}`);

    expect(firtsEscrow.status).toBe(201);
    expect(firtsEscrow.body.data.status).toBe("HELD");

    //  expect(held.status).toBe(200);
    // expect(held.body.data.status).toBe("HELD");

    const secondEscrow = await request(app)
      .post("/api/v1/escrows")
      .set("Authorization", `Bearer ${aliceToken}`)
      .send({
        sellerEmail: bob.user.email,
        amountKobo: 20000,
        description: "Escrow test",
      });

    expect(secondEscrow.status).toBe(201);
    expect(secondEscrow.body.data.status).toBe("HELD");

    const secondEscrowId = secondEscrow.body.data.id;

    const released = await request(app)
      .post(`/api/v1/escrows/${secondEscrowId}/release`)
      .set("Authorization", `Bearer ${aliceToken}`);

    expect(released.status).toBe(200);
    expect(released.body.data.status).toBe("RELEASED");
    // 2. Query ALL wallets via prisma.wallet.findMany()
    const wallets = await prisma.wallet.findMany();
    // 3. Sum all balances using BigInt: const sum = wallets.reduce((acc, w) => acc + w.balance, 0n);
    const sum = wallets.reduce((acc, wallet) => acc + wallet.balance, 0n);
    console.table(
      wallets.map((w) => ({
        type: w.type,
        userId: w.userId,
        balance: w.balance.toString(),
      })),
    );
    // 4. Assert expect(sum).toBe(0n);
    expect(sum).toBe(0n);
  });
});
