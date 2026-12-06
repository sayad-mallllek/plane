/**
 * Typed errors for the ombudsman, anonymous report, résumé and email list
 * modules. They carry the HTTP status and, on validation, the rejected fields: the
 * global handler (`buildErrorBody`) returns `{ detail, errors: [{path, message}] }`
 * and the screen marks each field.
 */
import type { FieldErrorItem } from "@utils/field-error";

export class DomainError extends Error {
  constructor(
    message: string,
    readonly status = 422
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class NotFoundError extends DomainError {
  constructor(message = "Record not found.") {
    super(message, 404);
  }
}

export class FieldValidationError extends DomainError {
  constructor(
    readonly errors: FieldErrorItem[],
    message = "Review the fields provided."
  ) {
    super(message, 400);
  }
}

/** Raises the validation when there is a rejected field. */
export function requireNoFieldErrors(errors: FieldErrorItem[], message?: string): void {
  if (!errors.length) return;
  throw new FieldValidationError(errors, message);
}
