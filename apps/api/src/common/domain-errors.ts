export class NotFoundError extends Error {
  override readonly name = "NotFoundError";
}

/** Requisição válida, mas que não faz sentido no estado atual (ex.: aceitar duas vezes). */
export class ConflictError extends Error {
  override readonly name = "ConflictError";
}
