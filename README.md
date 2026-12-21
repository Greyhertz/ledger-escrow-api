# Double-Entry Wallet & Escrow Ledger API

A production-oriented fintech backend built with **TypeScript, Node.js, Express 5, PostgreSQL (Prisma 7), and Redis**. Designed around double-entry bookkeeping, concurrency-safe row locking, idempotency keys, and cryptographic webhook verification.

## Architecture

```mermaid
flowchart LR
    Client["Client / Mobile App"] -->|JWT + Idempotency-Key| RateLimit["Redis Rate Limiter"]
    Paystack["Paystack Webhook"] -->|HMAC-SHA512 Raw Body| Express["Express 5 + Zod API"]
    RateLimit --> Express
    Express -->|ACID Tx + SELECT FOR UPDATE| Postgres[("PostgreSQL 16 Ledger")]
    RateLimit <-->|Counters & TTL| Redis[("Redis 7")]
```

## Core Financial Guarantees

- **Integer Minor Units (`BigInt`):** All amounts are stored in kobo to avoid floating-point rounding errors.
- **Double-Entry Bookkeeping:** Every balance mutation writes balanced `DEBIT` and `CREDIT` entries to an immutable `ledger_entries` table.
- **Database Guardrails:** PostgreSQL `CHECK` constraint prevents negative `USER` wallet balances; partial unique index prevents duplicate `NULL` system wallets.
- **Deadlock-Free Concurrency:** Multi-wallet operations lock rows in deterministic sorted ID order (`ORDER BY id ASC FOR UPDATE`).
- **Idempotency:** P2P transfers enforce per-user `Idempotency-Key` + SHA-256 payload hashing; Paystack webhooks enforce unique transaction references.

## API Endpoints

| Method | Endpoint                      | Auth   | Description                                   |
| :----- | :---------------------------- | :----- | :-------------------------------------------- |
| `GET`  | `/health`                     | Public | Postgres & Redis readiness check              |
| `POST` | `/api/v1/auth/register`       | Public | Atomically create user + NGN wallet           |
| `POST` | `/api/v1/auth/login`          | Public | Authenticate & issue JWT                      |
| `GET`  | `/api/v1/wallets/me`          | Bearer | Get authenticated user's balance              |
| `GET`  | `/api/v1/wallets/me/ledger`   | Bearer | Paginated immutable ledger history            |
| `POST` | `/api/v1/webhooks/paystack`   | HMAC   | Idempotent deposit webhook (`charge.success`) |
| `POST` | `/api/v1/transfers`           | Bearer | Atomic P2P transfer with `Idempotency-Key`    |
| `POST` | `/api/v1/escrows`             | Bearer | Lock buyer funds in `SYSTEM_ESCROW`           |
| `POST` | `/api/v1/escrows/:id/release` | Bearer | Buyer-only release to seller                  |
| `POST` | `/api/v1/escrows/:id/refund`  | Bearer | Seller-only refund to buyer                   |

## Quick Start

```bash
# 1. Start Postgres & Redis
docker compose up -d

# 2. Install & configure environment
pnpm install
cp .env.example .env

# 3. Apply migrations, generate client & seed system wallets
pnpm exec prisma migrate deploy
pnpm exec prisma generate
pnpm exec tsx prisma/seed.ts

# 4. Run concurrency test suite or dev server
pnpm test
pnpm dev
```

## Engineering Decisions & Trade-offs

<!-- TODO: Write 2-3 sentences for each in your own words! -->

- **Why pessimistic row locking (`SELECT ... FOR UPDATE`) in sorted ID order?**

## "Pessimistic locking (SELECT ... FOR UPDATE) serializes re-peated updates to same wallets so similar reuqest made at almost same time can't read the old balance whuich causes overdraft. Sorting wallets guarantees both requests lock the exact same wallet first to prevent deadlocking."

- **Why store `IdempotencyRecord` inside the database transaction instead of Redis only?**

## Soting IdempotencyRecord inside the same ACID databasse transaction guarantees proper acountability of the transactions.It gurantees all or noting meaning that money can never move without the idempotency record being saved atomically alongside it."

- **How does the global zero-sum invariant (`SUM(wallets) === 0`) catch silent bugs?**

## "In double-entry bookkeeping, every credit has a matching debit, so the sum of all user and system wallet balances must always equal zero. During testing, this invariant actually caught a real 120,000 kobo bug where SYSTEM_ESCROW was being debited instead of credited during escrow creation—even though individual user-balance tests were passing."
