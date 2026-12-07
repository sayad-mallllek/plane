/**
 * Screen rules for the TV panels: URL reading (key, rotation, sound), readable
 * time, tab rotation and color bands by volume and by delay.
 * Pure. Run with `bun test core/components/painel-tv`.
 */
import { describe, expect, it } from "bun:test";
import {
  PAINEIS_DA_TV,
  formatDuracao,
  formatHora,
  isPainelDaTv,
  proximaAba,
  readFaixaDoVolume,
  readOpcoesDaUrl,
  readUrgenciaDaEspera,
  buildOrigemDoChamado,
  readUrgenteDaVez,
} from "./painel-helpers";

describe("URL options", () => {
  it("reads the key, the rotation interval and the sound", () => {
    const opcoes = readOpcoesDaUrl("?key=ptv_abc&intervalo=25&som=1&uf=MT");
    expect(opcoes).toEqual({
      chave: "ptv_abc",
      intervaloSeg: 25,
      somLigado: true,
      uf: "MT",
      dias: null,
      interativo: false,
    });
  });

  it("with nothing in the URL, the interval is 15 s and the sound stays off", () => {
    expect(readOpcoesDaUrl("")).toEqual({
      chave: null,
      intervaloSeg: 15,
      somLigado: false,
      uf: null,
      dias: null,
      interativo: false,
    });
  });

  it("`?interativo=1` enables the filter bar even without login", () => {
    expect(readOpcoesDaUrl("?interativo=1").interativo).toBe(true);
    expect(readOpcoesDaUrl("?interativo=0").interativo).toBe(false);
  });

  it("an unreasonable interval falls back to the default", () => {
    expect(readOpcoesDaUrl("?intervalo=0").intervaloSeg).toBe(15);
    expect(readOpcoesDaUrl("?intervalo=abc").intervaloSeg).toBe(15);
    expect(readOpcoesDaUrl("?intervalo=600").intervaloSeg).toBe(300);
  });

  it("backups panel days stay between 1 and 30", () => {
    expect(readOpcoesDaUrl("?dias=7").dias).toBe(7);
    expect(readOpcoesDaUrl("?dias=99").dias).toBe(30);
    expect(readOpcoesDaUrl("?dias=0").dias).toBeNull();
  });
});

describe("known panels", () => {
  it("are the five on the TV", () => {
    expect(PAINEIS_DA_TV.map((p) => p.chave)).toEqual(["ti", "qualidade", "atendimento", "mapa", "backups"]);
    expect(isPainelDaTv("mapa")).toBe(true);
    expect(isPainelDaTv("financeiro")).toBe(false);
  });
});

describe("time", () => {
  it("shows minutes and seconds up to an hour, then hours and minutes", () => {
    expect(formatDuracao(45)).toBe("45s");
    expect(formatDuracao(90)).toBe("1min 30s");
    expect(formatDuracao(3_600)).toBe("1h 00min");
    expect(formatDuracao(7_380)).toBe("2h 03min");
    expect(formatDuracao(null)).toBe("—");
  });

  it("the clock time is local, without seconds", () => {
    expect(formatHora(new Date("2026-09-22T15:04:00"))).toMatch(/^\d{2}:\d{2} [AP]M$/);
  });
});

describe("tab rotation", () => {
  it("advances to the next one and loops back to the start", () => {
    expect(proximaAba(0, 3)).toBe(1);
    expect(proximaAba(2, 3)).toBe(0);
    expect(proximaAba(0, 0)).toBe(0);
  });
});

describe("stalled customer banner", () => {
  it("the ticket origin is system and entity, only what exists", () => {
    expect(buildOrigemDoChamado("Siart", "PREFEITURA DE NIOAQUE")).toBe("Siart · PREFEITURA DE NIOAQUE");
    expect(buildOrigemDoChamado(null, "PREFEITURA DE NIOAQUE")).toBe("PREFEITURA DE NIOAQUE");
    expect(buildOrigemDoChamado("Siart", null)).toBe("Siart");
    expect(buildOrigemDoChamado(null, null)).toBe("");
  });

  it("the urgent one of the moment follows the rotation index and never leaves the list", () => {
    const urgentes = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(readUrgenteDaVez(urgentes, 0)?.id).toBe("a");
    expect(readUrgenteDaVez(urgentes, 2)?.id).toBe("c");
    expect(readUrgenteDaVez(urgentes, 5)?.id).toBe("c");
    expect(readUrgenteDaVez([], 0)).toBeNull();
  });
});

describe("color bands", () => {
  it("ticket volume: green, yellow, red", () => {
    expect(readFaixaDoVolume(0)).toBe("vazio");
    expect(readFaixaDoVolume(3)).toBe("baixo");
    expect(readFaixaDoVolume(9)).toBe("medio");
    expect(readFaixaDoVolume(25)).toBe("alto");
  });

  it("a long wait lights yellow first and then red", () => {
    expect(readUrgenciaDaEspera(60)).toBe("normal");
    expect(readUrgenciaDaEspera(400)).toBe("atencao");
    expect(readUrgenciaDaEspera(1_200)).toBe("critico");
  });
});
