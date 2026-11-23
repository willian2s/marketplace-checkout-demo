-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "coupon_code" TEXT,
ADD COLUMN     "discount_cents" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "sellers" ADD COLUMN     "free_shipping_threshold_cents" INTEGER;

-- AlterTable
ALTER TABLE "sub_orders" ADD COLUMN     "discount_cents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "shipping_cents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "shipping_days" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "shipping_service" TEXT NOT NULL DEFAULT 'economy';

-- Pedidos anteriores ao frete ficam como econômico grátis; os novos sempre
-- informam a modalidade.
ALTER TABLE "sub_orders" ALTER COLUMN "shipping_days" DROP DEFAULT,
ALTER COLUMN "shipping_service" DROP DEFAULT;

-- CreateTable
CREATE TABLE "shipping_rates" (
    "id" TEXT NOT NULL,
    "service" TEXT NOT NULL,
    "zip_start" TEXT NOT NULL,
    "zip_end" TEXT NOT NULL,
    "max_weight_grams" INTEGER NOT NULL,
    "price_cents" INTEGER NOT NULL,
    "delivery_days" INTEGER NOT NULL,

    CONSTRAINT "shipping_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shipping_quotes" (
    "id" TEXT NOT NULL,
    "cart_hash" TEXT NOT NULL,
    "options" JSONB NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shipping_quotes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupons" (
    "code" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "percentage_bps" INTEGER,
    "amount_cents" INTEGER,
    "max_discount_cents" INTEGER,
    "min_items_cents" INTEGER NOT NULL DEFAULT 0,
    "starts_at" TIMESTAMP(3),
    "ends_at" TIMESTAMP(3),
    "max_uses" INTEGER,
    "used_count" INTEGER NOT NULL DEFAULT 0,
    "max_uses_per_buyer" INTEGER,
    "seller_id" TEXT,

    CONSTRAINT "coupons_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "coupon_redemptions" (
    "id" TEXT NOT NULL,
    "coupon_code" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "buyer_email_hash" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "discount_cents" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "coupon_redemptions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "shipping_rates_service_zip_start_zip_end_idx" ON "shipping_rates"("service", "zip_start", "zip_end");

-- CreateIndex
CREATE UNIQUE INDEX "coupon_redemptions_order_id_key" ON "coupon_redemptions"("order_id");

-- CreateIndex
CREATE INDEX "coupon_redemptions_coupon_code_buyer_email_hash_status_idx" ON "coupon_redemptions"("coupon_code", "buyer_email_hash", "status");

-- AddForeignKey
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_coupon_code_fkey" FOREIGN KEY ("coupon_code") REFERENCES "coupons"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Contagem de usos do cupom: nunca negativa nem acima do limite, mesmo que
-- uma regra do código falhe.
ALTER TABLE "coupons"
  ADD CONSTRAINT "coupons_used_count_limit" CHECK (
    "used_count" >= 0
    AND ("max_uses" IS NULL OR "used_count" <= "max_uses")
  );

ALTER TABLE "sub_orders"
  ADD CONSTRAINT "sub_orders_shipping_and_discount" CHECK (
    "shipping_cents" >= 0 AND "discount_cents" >= 0
  );

ALTER TABLE "orders"
  ADD CONSTRAINT "orders_discount" CHECK ("discount_cents" >= 0);
