import { timingSafeEqual } from "node:crypto";
import {
  Controller,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Post,
  UnauthorizedException,
} from "@nestjs/common";
import { ENV } from "../../config/config.module";
import type { Env } from "../../config/env";
import { DemoCleanupService } from "../demo/demo-cleanup.service";
import { JobsService } from "./jobs.service";

/**
 * Tarefas periódicas, chamadas por um agendamento externo (o cron da Vercel,
 * na demonstração pública) e também na subida da API, que hiberna e não tem
 * processo sempre ligado. Protegidas pelo cabeçalho `x-jobs-secret`.
 */
@Controller("internal/jobs")
export class JobsController {
  constructor(
    private readonly jobs: JobsService,
    private readonly cleanup: DemoCleanupService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Post("run")
  @HttpCode(200)
  run(@Headers("x-jobs-secret") secret: string | undefined) {
    this.checkSecret(secret);
    return this.jobs.run();
  }

  /** Limpeza diária da demonstração pública: sem a variável, não existe. */
  @Post("cleanup")
  @HttpCode(200)
  async cleanUp(@Headers("x-jobs-secret") secret: string | undefined) {
    if (!this.cleanup.enabled) throw new NotFoundException();
    this.checkSecret(secret);
    return this.cleanup.run();
  }

  private checkSecret(secret: string | undefined): void {
    const expected = Buffer.from(this.env.JOBS_SECRET);
    const received = Buffer.from(secret ?? "");
    if (
      received.length !== expected.length ||
      !timingSafeEqual(received, expected)
    ) {
      throw new UnauthorizedException();
    }
  }
}
