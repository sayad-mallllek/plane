/**
 * "Comment and move": Quality did not know how to send the ticket to
 * development (only by dragging did "comment before moving" appear). The button next
 * to Comment saves the comment and, only if it went in, changes the stage.
 * Run with `bun test core/components/comments/movimentacao`.
 */
import { describe, expect, it, mock } from "bun:test";
import { sendComentarioEMovimentacao } from "@/components/comments/movimentacao/comentar-e-movimentar";

const mover = async () => {
  throw new Error("Sua função não permite esta transição de etapa.");
};

describe("sendComentarioEMovimentacao", () => {
  it("comments first and then moves to the chosen stage", async () => {
    const ordem: string[] = [];
    const comentar = mock(async () => {
      ordem.push("comentar");
      return true;
    });
    const moverParaEtapa = mock(async (etapa: string) => {
      ordem.push(`mover:${etapa}`);
    });
    expect(await sendComentarioEMovimentacao({ comentar, mover: moverParaEtapa }, "dev")).toBe(true);
    expect(ordem).toEqual(["comentar", "mover:dev"]);
  });

  it("comment that did not go in (AI panel, error) does not move the ticket", async () => {
    const naoMover = mock(async () => undefined);
    expect(await sendComentarioEMovimentacao({ comentar: async () => false, mover: naoMover }, "dev")).toBe(false);
    expect(naoMover).not.toHaveBeenCalled();
  });

  it("refusal of the stage change returns false, with the comment already saved", async () => {
    const comentar = mock(async () => true);
    expect(await sendComentarioEMovimentacao({ comentar, mover }, "dev")).toBe(false);
    expect(comentar).toHaveBeenCalledTimes(1);
  });
});
