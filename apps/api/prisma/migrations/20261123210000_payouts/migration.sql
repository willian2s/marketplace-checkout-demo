-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "charged_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "sellers" ADD COLUMN     "payout_delay_days" INTEGER NOT NULL DEFAULT 15;

-- AlterTable
ALTER TABLE "sub_orders" ADD COLUMN     "delivered_at" TIMESTAMP(3),
ADD COLUMN     "shipped_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "payouts" (
    "id" TEXT NOT NULL,
    "sub_order_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "seller_id" TEXT NOT NULL,
    "gateway" TEXT NOT NULL,
    "recipient_id" TEXT NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "transfer_id" TEXT,
    "failure_reason" TEXT,
    "transferred_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payouts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "early_transfer_outcomes" (
    "gateway" TEXT NOT NULL,
    "transfer_id" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "early_transfer_outcomes_pkey" PRIMARY KEY ("gateway","transfer_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payouts_sub_order_id_key" ON "payouts"("sub_order_id");

-- CreateIndex
CREATE INDEX "payouts_status_idx" ON "payouts"("status");

-- CreateIndex
CREATE INDEX "payouts_seller_id_idx" ON "payouts"("seller_id");

-- CreateIndex
CREATE UNIQUE INDEX "payouts_gateway_transfer_id_key" ON "payouts"("gateway", "transfer_id");

-- AddForeignKey
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_sub_order_id_fkey" FOREIGN KEY ("sub_order_id") REFERENCES "sub_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Repasse sempre de valor positivo; prazo de liberação nunca negativo.
ALTER TABLE "payouts"
  ADD CONSTRAINT "payouts_amount_positive" CHECK ("amount_cents" > 0);
ALTER TABLE "sellers"
  ADD CONSTRAINT "sellers_payout_delay_days" CHECK ("payout_delay_days" >= 0);

-- Entrega só depois do envio.
ALTER TABLE "sub_orders"
  ADD CONSTRAINT "sub_orders_delivery_after_shipping" CHECK (
    "delivered_at" IS NULL OR ("shipped_at" IS NOT NULL AND "delivered_at" >= "shipped_at")
  );

-- Pedidos já cobrados antes desta migração: a última mudança de status é a
-- melhor aproximação da cobrança.
UPDATE "orders" SET "charged_at" = "updated_at"
WHERE "status" IN ('paid', 'captured', 'settled', 'partially_refunded', 'refunded');
