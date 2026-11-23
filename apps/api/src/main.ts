import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { ErrorFilter } from "./common/error.filter";
import { ENV } from "./config/config.module";
import type { Env } from "./config/env";

async function bootstrap(): Promise<void> {
  // `rawBody`: a assinatura dos webhooks é calculada sobre o corpo cru.
  const app = await NestFactory.create(AppModule, { rawBody: true });
  const env = app.get<Env>(ENV);
  app.useGlobalFilters(new ErrorFilter());
  if (env.WEB_ORIGINS.length > 0) {
    app.enableCors({
      origin: env.WEB_ORIGINS,
      methods: ["GET", "POST"],
      allowedHeaders: ["content-type", "idempotency-key"],
      maxAge: 600,
    });
  }
  app.enableShutdownHooks();
  await app.listen(env.PORT);
}

void bootstrap();
