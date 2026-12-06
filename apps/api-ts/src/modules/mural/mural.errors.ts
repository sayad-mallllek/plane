/** Typed message board errors: the route decides the status by `instanceof`, never by the text. */
import type { MuralFieldError } from "@modules/mural/mural.rules";

export class MuralError extends Error {
  constructor(
    message: string,
    readonly status = 422
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class MuralNotFoundError extends MuralError {
  constructor() {
    super("Message not found.", 404);
  }
}

/** Rejected body: each item goes back to the form field. */
export class MuralValidationError extends MuralError {
  constructor(readonly errors: MuralFieldError[]) {
    super("Review the message fields.", 400);
  }
}
