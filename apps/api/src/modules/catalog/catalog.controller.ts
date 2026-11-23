import { Controller, Get } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";

@Controller("catalog")
export class CatalogController {
  constructor(private readonly prisma: PrismaService) {}

  /** Vendedores e produtos de demonstração (seed). */
  @Get()
  async list() {
    const sellers = await this.prisma.seller.findMany({
      orderBy: { name: "asc" },
      include: { products: { orderBy: { name: "asc" } } },
    });
    return sellers.map((seller) => ({
      id: seller.id,
      name: seller.name,
      freeShippingThresholdCents: seller.freeShippingThresholdCents,
      acceptsPix: seller.acceptsPix,
      products: seller.products.map((product) => ({
        id: product.id,
        name: product.name,
        priceCents: product.priceCents,
        weightGrams: product.weightGrams,
      })),
    }));
  }
}
