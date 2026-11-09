import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { ENV } from "./config/config.module";
import type { Env } from "./config/env";

async function bootstrap(): Promise<void> {
  // `rawBody`: a assinatura dos webhooks é calculada sobre o corpo cru.
  const app = await NestFactory.create(AppModule, { rawBody: true });
  const env = app.get<Env>(ENV);
  app.enableShutdownHooks();
  await app.listen(env.PORT);
}

void bootstrap();
