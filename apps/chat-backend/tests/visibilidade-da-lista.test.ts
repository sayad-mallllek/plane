/**
 * Who sees which conversation in the attendant list, and who is notified when a
 * conversation changes owner. Pure: no database and no server.
 *
 * The rule is by the action matrix:
 *  - without `chat.ver_todas`, only the conversations assigned to oneself;
 *  - with `chat.ver_todas`, other people's too (including closed ones and the ones
 *    the person just transferred);
 *  - the queue and the bot (`bot`, `queued`) only with `chat.ver_fila`.
 *
 * The case that motivated the transfer rule: the owner transferred a service
 * and kept seeing the conversation. He sees other people's; those who do not see stop seeing
 * immediately.
 */
import { describe, expect, it } from "bun:test";
import { buildAvisosDaTransferencia } from "@/transferencia";
import { buildFiltroDaVisibilidade, isSessaoVisivel } from "@/visibilidade";

const EU = "eu";
const FILA = ["bot", "queued"];
const ADMIN = { verTodas: true, verFila: true };
const SO_AS_PROPRIAS = { verTodas: false, verFila: false };

const transferida = { assignedAttendantId: "recebeu", status: "active" };

describe("transferred conversation", () => {
  it("whoever sees other people's keeps seeing after transferring", () => {
    expect(isSessaoVisivel({ userId: "transferiu", ...ADMIN }, transferida)).toBe(true);
    expect(isSessaoVisivel({ userId: "transferiu", verTodas: true, verFila: false }, transferida)).toBe(true);
  });

  it("whoever only sees their own stops seeing", () => {
    expect(isSessaoVisivel({ userId: "transferiu", ...SO_AS_PROPRIAS }, transferida)).toBe(false);
  });

  it("whoever received it starts seeing it", () => {
    expect(isSessaoVisivel({ userId: "recebeu", ...SO_AS_PROPRIAS }, transferida)).toBe(true);
  });
});

describe("queue and bot", () => {
  it("without chat.ver_fila they never appear, even assigned to the person or with chat.ver_todas", () => {
    const acesso = { userId: "u", verTodas: true, verFila: false };
    expect(isSessaoVisivel(acesso, { assignedAttendantId: "u", status: "queued" })).toBe(false);
    expect(isSessaoVisivel(acesso, { assignedAttendantId: "u", status: "bot" })).toBe(false);
  });

  it("with chat.ver_fila they appear, even without an owner", () => {
    const acesso = { userId: "u", verTodas: false, verFila: true };
    expect(isSessaoVisivel(acesso, { assignedAttendantId: null, status: "queued" })).toBe(true);
    expect(isSessaoVisivel(acesso, { assignedAttendantId: "outro", status: "active" })).toBe(false);
  });
});

describe("query filter", () => {
  it("only one's own: assigned to oneself, outside the queue", () => {
    expect(buildFiltroDaVisibilidade({ userId: EU, ...SO_AS_PROPRIAS }, null)).toEqual({
      OR: [{ status: { notIn: FILA }, assignedAttendantId: EU }],
    });
    expect(buildFiltroDaVisibilidade({ userId: EU, ...SO_AS_PROPRIAS }, ["queued", "active"])).toEqual({
      OR: [{ status: { in: ["active"] }, assignedAttendantId: EU }],
    });
  });

  it("with see all: anyone's, still outside the queue", () => {
    expect(buildFiltroDaVisibilidade({ userId: EU, verTodas: true, verFila: false }, null)).toEqual({
      OR: [{ status: { notIn: FILA } }],
    });
  });

  it("with see queue: one's own and those waiting for an attendant or with the bot", () => {
    expect(buildFiltroDaVisibilidade({ userId: EU, verTodas: false, verFila: true }, null)).toEqual({
      OR: [{ status: { notIn: FILA }, assignedAttendantId: EU }, { status: { in: FILA } }],
    });
  });

  it("with both and a requested tab: each side gets the statuses that apply to it", () => {
    expect(buildFiltroDaVisibilidade({ userId: EU, ...ADMIN }, ["queued", "closed"])).toEqual({
      OR: [{ status: { in: ["closed"] } }, { status: { in: ["queued"] } }],
    });
  });

  it("requesting the queue tab without the action brings nothing", () => {
    expect(buildFiltroDaVisibilidade({ userId: EU, verTodas: true, verFila: false }, ["queued", "bot"])).toEqual({
      OR: [{ status: { in: [] } }],
    });
  });
});

describe("transfer notifications", () => {
  const base = { sessionId: "s1", clientName: "Maria", paraUserId: "recebeu" };

  it("whoever receives is notified; whoever was serving and whoever transferred remove the conversation from the list", () => {
    expect(buildAvisosDaTransferencia({ ...base, anteriorUserId: "atendia", porUserId: "gestor" })).toEqual([
      {
        userId: "recebeu",
        payload: { type: "session.transferred", session_id: "s1", to_user_id: "recebeu", client_name: "Maria" },
      },
      { userId: "atendia", payload: { type: "session.transferred_out", session_id: "s1", to_user_id: "recebeu" } },
      { userId: "gestor", payload: { type: "session.transferred_out", session_id: "s1", to_user_id: "recebeu" } },
    ]);
  });

  it("whoever transferred their own conversation receives a single notification", () => {
    const avisos = buildAvisosDaTransferencia({ ...base, anteriorUserId: "gestor", porUserId: "gestor" });
    expect(avisos.map((a) => a.userId)).toEqual(["recebeu", "gestor"]);
  });

  it("a conversation without an owner and a transfer made by the receiver do not generate an exit notification", () => {
    const avisos = buildAvisosDaTransferencia({ ...base, anteriorUserId: null, porUserId: "recebeu" });
    expect(avisos.map((a) => a.userId)).toEqual(["recebeu"]);
  });
});
