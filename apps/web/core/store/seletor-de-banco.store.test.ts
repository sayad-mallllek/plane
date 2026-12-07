/**
 * "/banco" selector: one per editor, and the global counter tells the peek that
 * there is a selector on screen (clicking it must not close the ticket).
 * Run with `bun test core/store/seletor-de-banco.store.test.ts`.
 */
import { describe, expect, it, mock } from "bun:test";
import { SeletorDeBanco, seletoresDeBancoAbertos } from "@/store/seletor-de-banco.store";

const BANCO = { envio: "1", nome: "a.zip", entidade: null, sistema: null, recebidoEm: null };

describe("SeletorDeBanco", () => {
  it("opening counts a selector on screen; choosing delivers the family and closes", () => {
    const seletor = new SeletorDeBanco();
    const aoEscolher = mock(() => undefined);
    seletor.open(aoEscolher);
    expect(seletoresDeBancoAbertos.hasAlgum).toBe(true);
    seletor.choose(BANCO);
    expect(aoEscolher).toHaveBeenCalledWith(BANCO);
    expect(seletor.isOpen).toBe(false);
    expect(seletoresDeBancoAbertos.hasAlgum).toBe(false);
  });

  it("opening the same selector twice does not count double", () => {
    const seletor = new SeletorDeBanco();
    seletor.open(() => undefined);
    seletor.open(() => undefined);
    seletor.close();
    expect(seletoresDeBancoAbertos.hasAlgum).toBe(false);
  });

  it("closing what was not opened does not leave the count negative", () => {
    const seletor = new SeletorDeBanco();
    seletor.close();
    new SeletorDeBanco().open(() => undefined);
    expect(seletoresDeBancoAbertos.hasAlgum).toBe(true);
  });
});
