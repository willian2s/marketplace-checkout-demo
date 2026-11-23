-- Cartão é sempre aceito; Pix é opcional por vendedor (decisão 6 da spec).
ALTER TABLE "sellers" ADD COLUMN "accepts_pix" BOOLEAN NOT NULL DEFAULT false;
