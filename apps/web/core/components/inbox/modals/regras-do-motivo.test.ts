/**
 * The reason for decisions on the request (refuse, not handled, reopen)
 * comes from the rich text editor (11/23/2026): the screen counts only the visible text,
 * with the same minimum as the server (`modules/solicitacao/motivo-escrito.rules.ts`),
 * and shows in the editor the error it returns in the `motivo_html` field.
 * Run with `bun test core/components/inbox/modals`.
 */
import { describe, expect, it } from "bun:test";
import {
  REGRAS_DA_REABERTURA,
  REGRAS_DA_RECUSA,
  REGRAS_DO_NAO_ATENDIDO,
  readTextoDoHtml,
} from "@/components/inbox/modals/regras-do-motivo";

describe("readTextoDoHtml", () => {
  it("strips the markup and joins the spaces", () => {
    expect(readTextoDoHtml("<p>Cliente <strong>não</strong> aceitou.</p><p></p>")).toBe("Cliente não aceitou.");
    expect(readTextoDoHtml("<p>a&nbsp;&amp;&nbsp;b</p>")).toBe("a & b");
    expect(readTextoDoHtml("<p></p>")).toBe("");
  });
});

describe("REGRAS_DA_RECUSA", () => {
  it("empty editor or short text asks for the reason with the minimum characters", () => {
    expect(REGRAS_DA_RECUSA.findPendencia("<p></p>")).toBe("Write the reason for the refusal with at least 10 characters.");
    expect(REGRAS_DA_RECUSA.findPendencia("<p><strong>não</strong></p>")).toBe(
      "Write the reason for the refusal with at least 10 characters."
    );
  });

  it("with the minimum, nothing is missing", () => {
    expect(REGRAS_DA_RECUSA.findPendencia("<p>Já existe no menu <em>Relatórios</em>.</p>")).toBeUndefined();
  });

  it("reads the message of the motivo_html field; without it, the detail; without anything, a general notice", () => {
    expect(REGRAS_DA_RECUSA.readErro({ detail: "x", errors: [{ path: "motivo_html", message: "Curto." }] })).toBe(
      "Curto."
    );
    expect(REGRAS_DA_RECUSA.readErro({ detail: "Sua função não permite." })).toBe("Sua função não permite.");
    expect(REGRAS_DA_RECUSA.readErro(undefined)).toBe("Could not refuse. Try again.");
  });
});

describe("REGRAS_DO_NAO_ATENDIDO", () => {
  it("short asks for what was missing; with the minimum, nothing is missing", () => {
    expect(REGRAS_DO_NAO_ATENDIDO.findPendencia("<p>faltou</p>")).toBe(
      "Write what was missing with at least 10 characters."
    );
    expect(REGRAS_DO_NAO_ATENDIDO.findPendencia("<p>O cliente ainda não emite a guia.</p>")).toBeUndefined();
  });

  it("without a server response, says it was not returned", () => {
    expect(REGRAS_DO_NAO_ATENDIDO.readErro(undefined)).toBe("Could not return to triage. Try again.");
  });
});

describe("REGRAS_DA_REABERTURA", () => {
  it("short asks for the reopening reason; with the minimum, nothing is missing", () => {
    expect(REGRAS_DA_REABERTURA.findPendencia("<p>insiste</p>")).toBe(
      "Write why to reopen with at least 10 characters."
    );
    expect(REGRAS_DA_REABERTURA.findPendencia("<p>O cliente não aceitou a recusa.</p>")).toBeUndefined();
  });

  it("without a server response, says it did not reopen", () => {
    expect(REGRAS_DA_REABERTURA.readErro(undefined)).toBe("Could not reopen. Try again.");
  });
});
