-- Carteira da subconta do vendedor no Asaas (027-07), criada por
-- `npm run asaas:sellers`; recebe a parte dele pelo split da cobrança.
ALTER TABLE "sellers" ADD COLUMN "asaas_wallet_id" TEXT;
CREATE UNIQUE INDEX "sellers_asaas_wallet_id_key" ON "sellers"("asaas_wallet_id");
