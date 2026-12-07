/**
 * Tabs of the global Requests. The screen opens on "Pending" for every role.
 * "Completed" is the handled request; the accepted one
 * of a completed ticket stays in "Pending", with the Completed tag, until
 * service confirms (11/23/2026). "All" lists everything together.
 */
import { describe, expect, it } from "bun:test";
import {
  ABAS_DA_TRIAGEM_GLOBAL,
  readAbaDaSolicitacao,
  readAbaPadraoDaTriagemGlobal,
  readMensagemDaListaVazia,
} from "@/components/inbox/global/abas-da-triagem-global";

describe("global triage tabs", () => {
  // Owner request (11/23/2026): every role lands on Pending. Before, Service
  // landed on Completed.
  it("every role lands on Pending", () => {
    expect(readAbaPadraoDaTriagemGlobal()).toBe("-2");
  });

  it("starts with All and In service (portal and ombudsman), then the triage ones and Completed", () => {
    expect(ABAS_DA_TRIAGEM_GLOBAL.map((aba) => aba.rotulo)).toEqual([
      "All",
      "In service",
      "Pending",
      "Refused",
      "Postponed",
      "Accepted",
      "Completed",
      "Duplicate",
    ]);
  });

  it("the default tab exists in the list", () => {
    expect(ABAS_DA_TRIAGEM_GLOBAL.map((aba) => aba.chave)).toContain(readAbaPadraoDaTriagemGlobal());
  });
});

describe("readAbaDaSolicitacao", () => {
  it("uses the situation the API returns", () => {
    expect(readAbaDaSolicitacao({ situacao: "concluido", status: 1 })?.rotulo).toBe("Completed");
    expect(readAbaDaSolicitacao({ situacao: "1", status: 1 })?.rotulo).toBe("Accepted");
  });

  it("without a situation, falls back to the status", () => {
    expect(readAbaDaSolicitacao({ status: -2 })?.rotulo).toBe("Pending");
  });

  it("unknown situation has no tab", () => {
    expect(readAbaDaSolicitacao({ status: 9 })).toBeUndefined();
  });
});

describe("readMensagemDaListaVazia", () => {
  it("names the chosen tab", () => {
    expect(readMensagemDaListaVazia("-2")).toBe('No requests with status "Pending".');
  });

  it("in All there is no status to name", () => {
    expect(readMensagemDaListaVazia("todos")).toBe("No requests.");
  });
});
