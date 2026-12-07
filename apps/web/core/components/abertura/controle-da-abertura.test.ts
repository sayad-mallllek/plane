/**
 * Avião opening: the loading screen only leaves after the application
 * is ready AND the airplane has completed one whole cycle (take off, fly, land).
 * While the application is not ready, the cycle repeats. Pure rules, no DOM.
 * Run with `bun test core/components/abertura`.
 */
import { describe, expect, it } from "bun:test";
import { buildControleDaAbertura } from "./controle-da-abertura";
import { buildProntidaoDaApp } from "./prontidao-da-app";

const controle = (exigirCicloCompleto = true) => {
  let encerramentos = 0;
  const c = buildControleDaAbertura({ exigirCicloCompleto, onEncerrar: () => encerramentos++ });
  return { c, encerramentos: () => encerramentos };
};

describe("opening control: the airplane always lands before the screen leaves", () => {
  it("cycle end without the app ready does not finish: the airplane takes off again", () => {
    const { c, encerramentos } = controle();
    c.onFimDoCiclo();
    c.onFimDoCiclo();
    expect(encerramentos()).toBe(0);
    expect(c.isEncerrada()).toBe(false);
  });

  it("app ready in mid-flight waits for the landing", () => {
    const { c, encerramentos } = controle();
    c.markPronta();
    expect(encerramentos()).toBe(0);
    c.onFimDoCiclo();
    expect(encerramentos()).toBe(1);
    expect(c.isEncerrada()).toBe(true);
  });

  it("cycles seen before the app was ready do not count: waits for the next landing", () => {
    const { c, encerramentos } = controle();
    c.onFimDoCiclo();
    c.markPronta();
    expect(encerramentos()).toBe(0);
    c.onFimDoCiclo();
    expect(encerramentos()).toBe(1);
  });

  it("finishes only once, even with more landings afterwards", () => {
    const { c, encerramentos } = controle();
    c.markPronta();
    c.onFimDoCiclo();
    c.onFimDoCiclo();
    c.markPronta();
    expect(encerramentos()).toBe(1);
  });

  it("without animation (reduced motion) finishes as soon as the app is ready", () => {
    const { c, encerramentos } = controle(false);
    c.markPronta();
    expect(encerramentos()).toBe(1);
  });

  it("timeout is the safety net: only finishes if the app is already ready", () => {
    const { c, encerramentos } = controle();
    c.onTempoEsgotado();
    expect(encerramentos()).toBe(0);
    c.markPronta();
    c.onTempoEsgotado();
    expect(encerramentos()).toBe(1);
  });
});

describe("app readiness: whoever arrives later also gets told", () => {
  it("notifies whoever subscribed before and whoever subscribes after it is ready", () => {
    const prontidao = buildProntidaoDaApp();
    const avisos: string[] = [];
    prontidao.onPronta(() => avisos.push("antes"));
    expect(prontidao.isPronta()).toBe(false);
    prontidao.markPronta();
    prontidao.markPronta();
    prontidao.onPronta(() => avisos.push("depois"));
    expect(prontidao.isPronta()).toBe(true);
    expect(avisos).toEqual(["antes", "depois"]);
  });

  it("cancelling the subscription stops notifying", () => {
    const prontidao = buildProntidaoDaApp();
    const avisos: string[] = [];
    const cancelar = prontidao.onPronta(() => avisos.push("nunca"));
    cancelar();
    prontidao.markPronta();
    expect(avisos).toEqual([]);
  });
});
