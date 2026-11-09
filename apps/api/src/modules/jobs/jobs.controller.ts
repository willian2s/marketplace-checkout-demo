import { timingSafeEqual } from "node:crypto";
import {
  Controller,
  Headers,
  HttpCode,
  Inject,
  Post,
  UnauthorizedException,
} from "@nestjs/common";
import { ENV } from "../../config/config.module";
import type { Env } from "../../config/env";
import { JobsService } from "./jobs.service";

/**
 * Tarefas periódicas, chamadas por um agendamento externo (GitHub Actions),
 * porque a API da demonstração hiberna e não tem processo sempre ligado.
 */
@Controller("internal/jobs")
export class JobsController {
  constructor(
    private readonly jobs: JobsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Post("run")
  @HttpCode(200)
  run(@Headers("x-jobs-secret") secret: string | undefined) {
    const expected = Buffer.from(this.env.JOBS_SECRET);
    const received = Buffer.from(secret ?? "");
    if (
      received.length !== expected.length ||
      !timingSafeEqual(received, expected)
    ) {
      throw new UnauthorizedException();
    }
    return this.jobs.run();
  }
}
