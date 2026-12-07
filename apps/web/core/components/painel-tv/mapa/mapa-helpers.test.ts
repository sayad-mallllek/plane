/**
 * Pure ticket map rules: marker size, spacing of neighboring cities, choice
 * between the tile map and the fallback drawing, and the mask that darkens
 * what lies outside the state.
 *
 * Run with `bun test core/components/painel-tv`.
 */
import { describe, expect, it } from "bun:test";
import {
  ANEL_DO_MUNDO,
  ERROS_ATE_A_RESERVA,
  buildMascaraDeFora,
  readAneisDaMalha,
  readContornoDoEstado,
  readFonteDoMapa,
  readLimitesDoEnquadramento,
  readRaioDoMarcador,
  spreadPontosProximos,
} from "./mapa-helpers";

const distancia = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) =>
  Math.hypot(a.lat - b.lat, a.lon - b.lon);

describe("marker size", () => {
  it("is discreet and grows just enough for the number to fit inside", () => {
    expect(readRaioDoMarcador(0)).toBe(10);
    expect(readRaioDoMarcador(9)).toBe(10);
    expect(readRaioDoMarcador(10)).toBe(11);
    expect(readRaioDoMarcador(120)).toBe(13);
  });
});

describe("map framing", () => {
  const estado = { sul: -24.07, oeste: -58.17, norte: -17.17, leste: -50.92 };

  it("with cities, frames the cities: the whole state would leave everything distant", () => {
    const pontos = [
      { chave: "a", lat: -18.1, lon: -54.5 },
      { chave: "b", lat: -23.1, lon: -55.2 },
      { chave: "c", lat: -20.4, lon: -57.6 },
    ];
    expect(readLimitesDoEnquadramento(pontos, estado)).toEqual({
      sul: -23.1,
      oeste: -57.6,
      norte: -18.1,
      leste: -54.5,
    });
  });

  it("with fewer than two cities, falls back to the whole state", () => {
    expect(readLimitesDoEnquadramento([], estado)).toEqual(estado);
    expect(readLimitesDoEnquadramento([{ chave: "a", lat: -20, lon: -54 }], estado)).toEqual(estado);
  });

  it("a city outside the state does not pull the framing", () => {
    const pontos = [
      { chave: "a", lat: -18.1, lon: -54.5 },
      { chave: "b", lat: -23.1, lon: -55.2 },
      { chave: "mt", lat: -15.6, lon: -56.1 },
    ];
    expect(readLimitesDoEnquadramento(pontos, estado)).toEqual({
      sul: -23.1,
      oeste: -55.2,
      norte: -18.1,
      leste: -54.5,
    });
  });
});

describe("spacing of neighboring cities", () => {
  const MINIMA = 0.2;

  it("a lone city does not move", () => {
    const posicoes = spreadPontosProximos([{ chave: "campo-grande", lat: -20.44, lon: -54.64 }], MINIMA);
    expect(posicoes.get("campo-grande")).toEqual({ lat: -20.44, lon: -54.64 });
  });

  it("overlapping cities are separated enough for both numbers to show", () => {
    const posicoes = spreadPontosProximos(
      [
        { chave: "a", lat: -20.4, lon: -54.6 },
        { chave: "b", lat: -20.41, lon: -54.61 },
      ],
      MINIMA
    );
    expect(distancia(posicoes.get("a")!, posicoes.get("b")!)).toBeGreaterThanOrEqual(MINIMA);
  });

  it("distant cities stay where they are", () => {
    const pontos = [
      { chave: "corumba", lat: -19.0, lon: -57.65 },
      { chave: "dourados", lat: -22.22, lon: -54.81 },
    ];
    const posicoes = spreadPontosProximos(pontos, MINIMA);
    expect(posicoes.get("corumba")).toEqual({ lat: -19.0, lon: -57.65 });
    expect(posicoes.get("dourados")).toEqual({ lat: -22.22, lon: -54.81 });
  });

  it("the result does not depend on the order the points arrive in", () => {
    const pontos = [
      { chave: "a", lat: -20.4, lon: -54.6 },
      { chave: "b", lat: -20.41, lon: -54.61 },
      { chave: "c", lat: -20.42, lon: -54.6 },
    ];
    const daOrdem = spreadPontosProximos(pontos, MINIMA);
    // oxlint-disable-next-line unicorn/no-array-reverse
    const doAvesso = spreadPontosProximos([...pontos].reverse(), MINIMA);
    // oxlint-disable-next-line unicorn/no-array-sort
    expect([...daOrdem.entries()].sort()).toEqual([...doAvesso.entries()].sort());
  });
});

describe("tile map or fallback drawing", () => {
  it("without network, goes straight to the fallback drawing", () => {
    expect(readFonteDoMapa({ isOnline: false, tilesCarregados: 0, errosDeTile: 0 })).toBe("reserva");
  });

  it("with network and no errors, uses the tiles", () => {
    expect(readFonteDoMapa({ isOnline: true, tilesCarregados: 0, errosDeTile: 0 })).toBe("tiles");
  });

  it("consecutive errors at the start drop it to the fallback", () => {
    expect(readFonteDoMapa({ isOnline: true, tilesCarregados: 0, errosDeTile: ERROS_ATE_A_RESERVA })).toBe("reserva");
  });

  it("a tile that already painted holds the map: a later error does not blank the screen", () => {
    expect(readFonteDoMapa({ isOnline: true, tilesCarregados: 12, errosDeTile: 40 })).toBe("tiles");
  });
});

describe("mask for what is outside the state", () => {
  const malha = {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: { ibge: 5002704 },
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [-54, -20],
              [-53, -20],
              [-53, -21],
              [-54, -20],
            ],
          ],
        },
      },
      {
        type: "Feature",
        properties: { ibge: 5003702 },
        geometry: {
          type: "MultiPolygon",
          coordinates: [
            [
              [
                [-55, -22],
                [-54, -22],
                [-54, -23],
                [-55, -22],
              ],
            ],
          ],
        },
      },
    ],
  };

  it("reads the rings of Polygon and MultiPolygon", () => {
    expect(readAneisDaMalha(malha)).toHaveLength(2);
  });

  it("the first ring is the world and the others become holes in lat/lon", () => {
    const mascara = buildMascaraDeFora(readAneisDaMalha(malha));
    expect(mascara[0]).toEqual(ANEL_DO_MUNDO);
    expect(mascara).toHaveLength(3);
    expect(mascara[1]![0]).toEqual([-20, -54]);
  });
});

describe("state outline", () => {
  // Two square municipalities side by side: the border between them is the only
  // edge both share, and it is precisely the one that must not become the state outline.
  const esquerda = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
    [0, 0],
  ];
  const direita = [
    [1, 0],
    [2, 0],
    [2, 1],
    [1, 1],
    [1, 0],
  ];

  it("the border between two neighboring municipalities is not part of the outline", () => {
    const contorno = readContornoDoEstado([esquerda, direita]);
    const divisa = contorno.filter(
      (segmento) => segmento[0]![1] === 1 && segmento[1]![1] === 1 && segmento[0]![0] !== segmento[1]![0]
    );
    expect(divisa).toEqual([]);
    expect(contorno).toHaveLength(6);
  });

  it("a lone municipality has all edges in the outline", () => {
    expect(readContornoDoEstado([esquerda])).toHaveLength(4);
  });
});
