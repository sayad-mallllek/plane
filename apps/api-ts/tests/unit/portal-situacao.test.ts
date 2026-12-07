/**
 * What the client reads in the "status" column.
 *
 * They know nothing of triage, duplicates or state groups: they know "what
 * happened to my request". Refused and duplicate are not ticket states:
 * they are triage outcomes, which is why they come before looking at the state.
 */
import { describe, expect, it } from "bun:test";
import { situacaoDaSolicitacao } from "@modules/portal/situacao";

const emAnalise = { name: "Em Análise", group: "started", color: "#f59e0b", isTriage: false };
const triagem = { name: "Triagem", group: "triage", color: "#94a3b8", isTriage: true };

describe("situacaoDaSolicitacao", () => {
  it("shows the ticket state once triage has accepted it", () => {
    const situacao = situacaoDaSolicitacao({ intakeStatus: 1, estado: emAnalise });
    expect(situacao.rotulo).toBe("Em Análise");
    expect(situacao.grupo).toBe("started");
  });

  it("says 'In triage' while nobody has decided", () => {
    expect(situacaoDaSolicitacao({ intakeStatus: -2, estado: triagem }).rotulo).toBe("In triage");
    expect(situacaoDaSolicitacao({ intakeStatus: 0, estado: triagem }).rotulo).toBe("In triage");
  });

  it("says 'In triage' also when the ticket has no state yet", () => {
    expect(situacaoDaSolicitacao({ intakeStatus: -2, estado: null }).rotulo).toBe("In triage");
  });

  it("calls refused what triage refused", () => {
    const situacao = situacaoDaSolicitacao({ intakeStatus: -1, estado: emAnalise });
    expect(situacao.rotulo).toBe("Refused");
    expect(situacao.grupo).toBe("cancelled");
  });

  it("calls duplicate what triage marked as repeated", () => {
    expect(situacaoDaSolicitacao({ intakeStatus: 2, estado: emAnalise }).rotulo).toBe("Duplicate");
  });
});
