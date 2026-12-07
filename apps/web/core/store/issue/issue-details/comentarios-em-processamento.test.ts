/**
 * Comment that is still being processed (AI analysis + saving): anyone who
 * closed the ticket in the meantime lost the text. The registry says, per
 * ticket, whether a comment is in progress, so the peek and the page can warn
 * before leaving. Run with `bun test core/store/issue/issue-details`.
 */
import { describe, expect, it } from "bun:test";
import { ComentariosEmProcessamento } from "@/store/issue/issue-details/comentarios-em-processamento";

describe("ComentariosEmProcessamento", () => {
  it("marks the ticket while the comment is being processed", () => {
    const registro = new ComentariosEmProcessamento();
    registro.start("c1");
    expect(registro.isProcessando("c1")).toBe(true);
    expect(registro.isProcessando("c2")).toBe(false);
    registro.end("c1");
    expect(registro.isProcessando("c1")).toBe(false);
  });

  it("two sends on the same ticket: only releases when both finish", () => {
    const registro = new ComentariosEmProcessamento();
    registro.start("c1");
    registro.start("c1");
    registro.end("c1");
    expect(registro.isProcessando("c1")).toBe(true);
    registro.end("c1");
    expect(registro.isProcessando("c1")).toBe(false);
  });

  it("finishing something that never started does not make the count negative", () => {
    const registro = new ComentariosEmProcessamento();
    registro.end("c1");
    registro.start("c1");
    expect(registro.isProcessando("c1")).toBe(true);
  });

  it("says whether any comment is being processed", () => {
    const registro = new ComentariosEmProcessamento();
    expect(registro.hasAlgumProcessando).toBe(false);
    registro.start("c1");
    expect(registro.hasAlgumProcessando).toBe(true);
  });
});

describe("comment draft", () => {
  it("written but unsent text stays marked until sent or deleted", () => {
    const registro = new ComentariosEmProcessamento();
    registro.setRascunho("c1", true);
    expect(registro.readAvisoDeSaida("c1")).toBe("rascunho");
    registro.setRascunho("c1", false);
    expect(registro.readAvisoDeSaida("c1")).toBeNull();
  });

  it("processing beats the draft: the warning is to wait", () => {
    const registro = new ComentariosEmProcessamento();
    registro.setRascunho("c1", true);
    registro.start("c1");
    expect(registro.readAvisoDeSaida("c1")).toBe("processando");
  });

  it("with no text and no send, leaves without a warning", () => {
    expect(new ComentariosEmProcessamento().readAvisoDeSaida("c1")).toBeNull();
  });

  it("a draft counts toward the warning when leaving the page", () => {
    const registro = new ComentariosEmProcessamento();
    registro.setRascunho("c1", true);
    expect(registro.hasAlgumProcessando).toBe(false);
    expect(registro.hasAlgoParaPerder).toBe(true);
  });
});
