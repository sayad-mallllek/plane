/**
 * Typed after-service follow-up errors, with the HTTP status. The API `errorHandler`
 * returns `{detail, errors}` and the UI puts each `errors[i]` on the field of the same name.
 */
import type { PosFieldError } from "@modules/pos-atendimento/pos-atendimento.rules";

export class PosAtendimentoError extends Error {
  constructor(
    message: string,
    readonly status = 422,
    readonly errors?: PosFieldError[]
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class PosNotFoundError extends PosAtendimentoError {
  constructor(message = "After-service follow-up not found.") {
    super(message, 404);
  }
}

export class PosConflictError extends PosAtendimentoError {
  constructor(message: string) {
    super(message, 409);
  }
}

export class PosNotConcludedError extends PosAtendimentoError {
  constructor(message: string) {
    super(message, 422);
  }
}

/** Form rejected: each item goes back to its field. */
export class PosValidationError extends PosAtendimentoError {
  constructor(errors: PosFieldError[]) {
    super("Review the after-service follow-up fields.", 400, errors);
  }
}
