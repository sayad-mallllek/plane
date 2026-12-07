/**
 * When the screen shows Handled / Not handled: accepted request with the
 * ticket completed, for whoever opened it, whoever opens requests (intake.create)
 * or whoever triages. Same rule as the server (atendimento-da-solicitacao.rules.ts).
 * Run with `bun test core/components/inbox/content`.
 */
import { describe, expect, it } from "bun:test";
import { isConfirmacaoDoAtendimento } from "@/components/inbox/content/confirmacao-do-atendimento";

const ACEITA = 1;
const nada = () => false;
const atendimento = (acao: string) => acao === "intake.create";

describe("isConfirmacaoDoAtendimento", () => {
  it("accepted and completed, for Service: shows", () => {
    expect(
      isConfirmacaoDoAtendimento({ status: ACEITA, grupo: "completed", isQuemAbriu: false, can: atendimento })
    ).toBe(true);
  });

  it("whoever opened it sees it even without the action", () => {
    expect(isConfirmacaoDoAtendimento({ status: ACEITA, grupo: "completed", isQuemAbriu: true, can: nada })).toBe(true);
  });

  it("ticket still in progress: nothing to confirm", () => {
    expect(isConfirmacaoDoAtendimento({ status: ACEITA, grupo: "started", isQuemAbriu: true, can: atendimento })).toBe(
      false
    );
  });

  it("already handled or refused: does not show", () => {
    expect(isConfirmacaoDoAtendimento({ status: 3, grupo: "completed", isQuemAbriu: true, can: atendimento })).toBe(
      false
    );
    expect(isConfirmacaoDoAtendimento({ status: -1, grupo: "completed", isQuemAbriu: true, can: atendimento })).toBe(
      false
    );
  });

  it("without the action and without having opened it: does not show", () => {
    expect(isConfirmacaoDoAtendimento({ status: ACEITA, grupo: "completed", isQuemAbriu: false, can: nada })).toBe(
      false
    );
  });
});
