/**
 * Stage selector on the ticket screen: the API refusal (`errors: [{path, message}]`)
 * goes back next to the field. Run with `bun test core/components/issues/issue-detail`.
 */
import { describe, expect, it } from "bun:test";
import { applyApiFieldErrors } from "@/helpers/api-field-errors.helper";
import { buildStateFieldErrorHandler } from "@/components/issues/issue-detail/state-field.rules";

const RECUSA = {
  detail: "Comente no chamado antes de mudar a etapa.",
  errors: [{ path: "state_id", message: "Comente no chamado antes de mudar a etapa." }],
};

describe("buildStateFieldErrorHandler", () => {
  it("takes the state_id field message next to the selector", () => {
    let mensagem: string | undefined;
    const aviso = applyApiFieldErrors(
      RECUSA,
      buildStateFieldErrorHandler((m) => (mensagem = m)),
      "Falha"
    );
    expect(mensagem).toBe("Comente no chamado antes de mudar a etapa.");
    expect(aviso).toBe("Comente no chamado antes de mudar a etapa.");
  });

  it("ignores an error from another field", () => {
    let mensagem: string | undefined;
    applyApiFieldErrors(
      { detail: "x", errors: [{ path: "name", message: "Informe o título." }] },
      buildStateFieldErrorHandler((m) => (mensagem = m)),
      "Falha"
    );
    expect(mensagem).toBeUndefined();
  });

  it("refusal without a field (forbidden transition) stays only in the notice", () => {
    let mensagem: string | undefined;
    const aviso = applyApiFieldErrors(
      { detail: "Sua função não permite esta transição de estado." },
      buildStateFieldErrorHandler((m) => (mensagem = m)),
      "Falha"
    );
    expect(mensagem).toBeUndefined();
    expect(aviso).toBe("Sua função não permite esta transição de estado.");
  });
});
