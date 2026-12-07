/**
 * The customer rating: when to ask and who can read it.
 *
 * Two defects seen in production:
 *
 *  - Closing a conversation that NOBODY served opened the satisfaction
 *    survey. Someone who only opened the chat and gave up was invited to rate a
 *    service that never happened.
 *  - The score and comment showed up for the rated agent themselves. The
 *    survey is a management tool: whoever reads it is whoever has `chat.ver_avaliacao`
 *    (by default, only the administrator).
 */
import { describe, expect, it } from "bun:test";
import { isRespostaDaAvaliacao } from "@/rating";
import { applyVisaoDaAvaliacao, hasAtendimento, withoutAvaliacao, serializeSession } from "@/sessoes";

type ConversaDoBanco = {
  id: string;
  protocol: string;
  channel: string;
  workspaceId: string;
  status: string;
  createdAt: Date;
  assignedAttendantId: string | null;
  ratingScore: number | null;
  ratingComment: string | null;
  ratingState: string | null;
};

const conversa = (extra: Partial<ConversaDoBanco> = {}): ConversaDoBanco => ({
  id: "s1",
  protocol: "2026000123",
  channel: "native",
  workspaceId: "quality",
  status: "closed",
  createdAt: new Date("2026-08-21T12:00:00Z"),
  assignedAttendantId: null,
  ratingScore: 5,
  ratingComment: "Excellent service",
  ratingState: "done",
  ...extra,
});

describe("hasAtendimento", () => {
  it("is false while nobody has taken the conversation", () => {
    expect(hasAtendimento(conversa({ assignedAttendantId: null }))).toBe(false);
  });

  it("is true when an agent has taken it", () => {
    expect(hasAtendimento(conversa({ assignedAttendantId: "u-1" }))).toBe(true);
  });
});

describe("withoutAvaliacao", () => {
  it("clears score and comment", () => {
    const vista = withoutAvaliacao(serializeSession(conversa({ assignedAttendantId: "u-1" })));
    expect(vista.rating_score).toBeNull();
    expect(vista.rating_comment).toBeNull();
  });

  it("changes nothing else in the conversation", () => {
    const completa = serializeSession(conversa({ assignedAttendantId: "u-1" }));
    const vista = withoutAvaliacao(completa);
    expect(vista.protocol).toBe(completa.protocol);
    expect(vista.status).toBe(completa.status);
    expect(vista.assigned_attendant_id).toBe(completa.assigned_attendant_id);
  });
});

describe("serializeSession", () => {
  it("delivers the rating to whoever is entitled to see it", () => {
    const completa = serializeSession(conversa({ assignedAttendantId: "u-1" }));
    expect(completa.rating_score).toBe(5);
    expect(completa.rating_comment).toBe("Excellent service");
  });
});

describe("applyVisaoDaAvaliacao", () => {
  it("with chat.ver_avaliacao, the conversation comes out with the score and comment", () => {
    const vista = applyVisaoDaAvaliacao(serializeSession(conversa()), true);
    expect(vista).toMatchObject({ rating_score: 5, rating_comment: "Excellent service" });
  });

  it("without the action, it comes out without both", () => {
    const vista = applyVisaoDaAvaliacao(serializeSession(conversa()), false);
    expect(vista).toMatchObject({ rating_score: null, rating_comment: null });
  });
});

const encerrada = (ratingState: string | null) => ({ status: "closed", ratingState });

describe("isRespostaDaAvaliacao (WhatsApp)", () => {
  // The survey answer goes to the score, which only comes out with `chat.ver_avaliacao`.
  // Saved as a customer message, it showed up for the rated agent.

  it("a score from 1 to 5 while the survey waits for the score", () => {
    expect(isRespostaDaAvaliacao(encerrada("awaiting_score"), "5, adorei")).toBe(true);
  });

  it("any text while the survey waits for the comment", () => {
    expect(isRespostaDaAvaliacao(encerrada("awaiting_comment"), "Demorou demais")).toBe(true);
  });

  it("text without a score is not an answer: it stays in the conversation", () => {
    expect(isRespostaDaAvaliacao(encerrada("awaiting_score"), "obrigado")).toBe(false);
  });

  it("outside the survey nothing is an answer", () => {
    expect(isRespostaDaAvaliacao(encerrada("done"), "5")).toBe(false);
    expect(isRespostaDaAvaliacao(encerrada(null), "5")).toBe(false);
    expect(isRespostaDaAvaliacao({ status: "active", ratingState: "awaiting_score" }, "5")).toBe(false);
  });
});
