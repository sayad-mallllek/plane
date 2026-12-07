/**
 * Validation error that goes back to the form field: `errors: [{ path, message }]`.
 */
import { describe, expect, it } from "bun:test";
import { buildErrorBody, createFieldError } from "@utils/field-error";

describe("createFieldError", () => {
  it("becomes 400 with the field path", () => {
    expect(createFieldError("zip_code", "Informe o CEP com 8 dígitos.")).toEqual({
      status: 400,
      message: "Informe o CEP com 8 dígitos.",
      path: "zip_code",
    });
  });
});

describe("buildErrorBody", () => {
  it("a field error carries `errors` in addition to `detail`", () => {
    expect(buildErrorBody(createFieldError("reason", "Informe o motivo."))).toEqual({
      detail: "Informe o motivo.",
      errors: [{ path: "reason", message: "Informe o motivo." }],
    });
  });

  it("an error with several fields (e.g. visit closing) passes the whole list through", () => {
    const errors = [
      { path: "summary", message: "Informe o resumo." },
      { path: "conclusion", message: "Informe a conclusão." },
    ];
    expect(buildErrorBody({ status: 422, message: "Complete o relatório.", errors })).toEqual({
      detail: "Complete o relatório.",
      errors,
    });
  });

  it("a common error keeps only `detail`", () => {
    expect(buildErrorBody({ status: 403, message: "Sem permissão." })).toEqual({ detail: "Sem permissão." });
  });
});
