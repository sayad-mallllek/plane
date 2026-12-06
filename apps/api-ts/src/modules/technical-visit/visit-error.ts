import type { VisitFieldError } from "@modules/technical-visit/visit-closing";

/**
 * Business error of the visit with the HTTP status. The API `errorHandler` returns
 * `{detail, errors}`, and the screen puts each `errors[i]` on the field of the same name.
 */
export class VisitError extends Error {
  constructor(
    message: string,
    readonly status = 422,
    readonly errors?: VisitFieldError[]
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class VisitNotFoundError extends VisitError {
  constructor(message = "Visit not found.") {
    super(message, 404);
  }
}

/** Invalid reference (technician, entity, system, module, ticket): goes back to the field. */
export class VisitReferenceError extends VisitError {
  constructor(errors: VisitFieldError[]) {
    super("Review the highlighted fields.", 400, errors);
  }
}

export class VisitClosingError extends VisitError {
  constructor(errors: VisitFieldError[]) {
    super("The visit cannot be closed yet.", 422, errors);
  }
}
