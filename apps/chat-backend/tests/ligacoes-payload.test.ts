/**
 * FreePBX calls: reading what the PBX sends, what the attendant sends on
 * completing and on linking the ticket, and the settings extensions. Pure, no database.
 */
import { describe, expect, test } from "bun:test";
import { parseChamado, parseConclusao, parseLigacaoRecebida, parseRamais } from "@/ligacoes/payload";

const pathsOf = (r: { ok: boolean; errors?: { path: string }[] }) => (r.ok ? [] : r.errors!.map((e) => e.path));

describe("parseLigacaoRecebida", () => {
  test("reads the full PBX payload", () => {
    const r = parseLigacaoRecebida({
      call_id: "1695390000.123",
      caller: "(67) 98881-0001",
      extension: 201,
      started_at: "2026-09-22T13:00:00Z",
      ended_at: "2026-09-22T13:05:00Z",
      duration_sec: "300",
      recording_url: "https://pbx.local/rec/1.wav",
      status: "answered",
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toEqual({
      callId: "1695390000.123",
      caller: "(67) 98881-0001",
      extension: "201",
      startedAt: new Date("2026-09-22T13:00:00Z"),
      endedAt: new Date("2026-09-22T13:05:00Z"),
      durationSec: 300,
      recordingUrl: "https://pbx.local/rec/1.wav",
      status: "answered",
    });
  });

  test("only call_id is required; without status the call counts as answered", () => {
    const r = parseLigacaoRecebida({ call_id: "abc" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.status).toBe("answered");
    expect(r.data.caller).toBeNull();
    expect(r.data.startedAt).toBeNull();
  });

  test("accepts a date in seconds since 1970 (CDR format)", () => {
    const r = parseLigacaoRecebida({ call_id: "x", started_at: 1790000000 });
    expect(r.ok && r.data.startedAt?.getTime()).toBe(1790000000 * 1000);
  });

  test("FreePBX disposition becomes answered or missed", () => {
    const status = (s: string) => {
      const r = parseLigacaoRecebida({ call_id: "x", status: s });
      return r.ok ? r.data.status : null;
    };
    expect(status("ANSWERED")).toBe("answered");
    expect(status("NO ANSWER")).toBe("missed");
    expect(status("busy")).toBe("missed");
    expect(status("FAILED")).toBe("missed");
    expect(status("missed")).toBe("missed");
  });

  test("returns each rejected field with its path", () => {
    const r = parseLigacaoRecebida({
      call_id: "  ",
      started_at: "ontem",
      duration_sec: -3,
      recording_url: "ftp://pbx/rec.wav",
      status: "talvez",
    });
    expect(pathsOf(r).toSorted()).toEqual(["call_id", "duration_sec", "recording_url", "started_at", "status"]);
  });

  test("a body that is not an object rejects call_id", () => {
    expect(pathsOf(parseLigacaoRecebida(null))).toEqual(["call_id"]);
  });
});

describe("parseConclusao", () => {
  const projeto = "0198f7c2-0000-7000-8000-000000000001";

  test("an already detected contact spares registration", () => {
    const r = parseConclusao({ project_id: projeto, descricao: "  Dúvida no boleto " }, { hasContato: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toEqual({ projectId: projeto, descricao: "Dúvida no boleto", contact: null });
  });

  test("without a detected contact, requires choosing or registering", () => {
    const r = parseConclusao({ project_id: projeto, descricao: "x" }, { hasContato: false });
    expect(pathsOf(r)).toEqual(["contact"]);
  });

  test("a contact chosen in the search or typed in both work", () => {
    const escolhido = parseConclusao(
      { project_id: projeto, descricao: "x", contact: { contact_id: projeto } },
      { hasContato: false }
    );
    const digitado = parseConclusao(
      { project_id: projeto, descricao: "x", contact: { name: "Maria" } },
      { hasContato: false }
    );
    expect(escolhido.ok && escolhido.data.contact).toEqual({ contact_id: projeto });
    expect(digitado.ok && digitado.data.contact).toEqual({ name: "Maria" });
  });

  test("system and description are required", () => {
    const r = parseConclusao({ project_id: "nao-e-uuid", descricao: " " }, { hasContato: true });
    expect(pathsOf(r).toSorted()).toEqual(["descricao", "project_id"]);
  });
});

describe("parseChamado", () => {
  const id = "0198f7c2-0000-7000-8000-000000000002";

  test("reads intake or ticket", () => {
    expect(parseChamado({ kind: "intake", issue_id: id })).toEqual({ ok: true, data: { kind: "intake", issueId: id } });
    expect(parseChamado({ kind: "issue", issue_id: id })).toEqual({ ok: true, data: { kind: "issue", issueId: id } });
  });

  test("rejects unknown type and id", () => {
    expect(pathsOf(parseChamado({ kind: "ticket", issue_id: "1" })).toSorted()).toEqual(["issue_id", "kind"]);
  });
});

describe("parseRamais", () => {
  const ana = "0198f7c2-0000-7000-8000-00000000000a";
  const bia = "0198f7c2-0000-7000-8000-00000000000b";
  const atendentes = new Set([ana, bia]);

  test("reads the extension list per person", () => {
    const r = parseRamais(
      {
        ramais: [
          { extension: " 201 ", user_id: ana },
          { extension: 202, user_id: bia },
        ],
      },
      atendentes
    );
    expect(r).toEqual({
      ok: true,
      data: [
        { extension: "201", userId: ana },
        { extension: "202", userId: bia },
      ],
    });
  });

  test("a repeated, empty or non-serving extension is rejected on its own field", () => {
    const r = parseRamais(
      {
        ramais: [
          { extension: "201", user_id: ana },
          { extension: "201", user_id: bia },
          { extension: "", user_id: ana },
          { extension: "300", user_id: "0198f7c2-0000-7000-8000-0000000000ff" },
        ],
      },
      atendentes
    );
    expect(pathsOf(r)).toEqual(["ramais[1].extension", "ramais[2].extension", "ramais[3].user_id"]);
  });

  test("a missing list is rejected", () => {
    expect(pathsOf(parseRamais({}, atendentes))).toEqual(["ramais"]);
  });
});
