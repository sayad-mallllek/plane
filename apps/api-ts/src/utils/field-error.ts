// Validation error tied to a field. The global handler turns it into
// `{ detail, errors: [{ path, message }] }`, and the screen injects the message into the field
// with `setError(path, ...)` besides the notice.

export type FieldErrorItem = { path: string; message: string };

// `errors` covers refusal with several fields at once (e.g. closing the visit
// without a summary and without a conclusion); `path` covers the single-field case.
export type HttpError = { status: number; message: string; path?: string; errors?: FieldErrorItem[] };

export type ErrorBody = { detail: string; errors?: FieldErrorItem[] };

export function createFieldError(path: string, message: string): HttpError {
  return { status: 400, message, path };
}

export function buildErrorBody(error: HttpError): ErrorBody {
  if (Array.isArray(error.errors)) return { detail: error.message, errors: error.errors };
  if (!error.path) return { detail: error.message };
  return { detail: error.message, errors: [{ path: error.path, message: error.message }] };
}
