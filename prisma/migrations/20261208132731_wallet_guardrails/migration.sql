-- This is an empty migration.
ALTER TABLE "wallets"
ADD CONSTRAINT "wallets_user_balance_non_negative"
CHECK ("type" <> 'USER' OR "balance" >= 0);

CREATE UNIQUE INDEX "wallets_system_type_currency_unique"
ON "wallets"("type", "currency")
WHERE "user_id" IS NULL;