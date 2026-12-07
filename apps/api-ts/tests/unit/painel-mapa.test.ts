/**
 * Map panel: where each entity lands (stored coordinate, otherwise the municipality
 * by city name), grouping by city, the totals and the "Sem localização" list.
 * Pure — no database.
 */
import { describe, expect, it } from "bun:test";
import { buildMapa, normalizeCidade, resolveLocalDaEntidade, type EntidadeDoMapa } from "@modules/painel-tv/mapa/mapa";

const MUNICIPIOS = [
  { ibge: 5002704, nome: "Campo Grande", uf: "MS", lat: -20.4428, lon: -54.6464 },
  { ibge: 5003702, nome: "Dourados", uf: "MS", lat: -22.2231, lon: -54.812 },
  { ibge: 5007950, nome: "Selvíria", uf: "MS", lat: -20.3665, lon: -51.4246 },
];

const COORDENADAS = {
  "42": { sac: 204, lat: -20.37, lon: -51.42, cidade: "Selvíria", uf: "MS", ibge: 5007950 },
  "7": { sac: 12, lat: null, lon: null, cidade: "", uf: "", ibge: null },
};

const entidade = (over: Partial<EntidadeDoMapa> = {}): EntidadeDoMapa => ({
  id: "e1",
  nome: "Prefeitura",
  cidade: "Campo Grande",
  uf: "MS",
  legacyId: null,
  abertos: 0,
  urgentes: 0,
  ...over,
});

const dados = { municipios: MUNICIPIOS, coordenadas: COORDENADAS };

describe("city name", () => {
  it("ignores accent, case, repeated spaces and the state suffix", () => {
    expect(normalizeCidade("  SÃO   Gabriel do Oeste/MS ")).toBe("sao gabriel do oeste");
    expect(normalizeCidade("Selvíria - MS")).toBe("selviria");
    expect(normalizeCidade("Figueirão")).toBe("figueirao");
    expect(normalizeCidade("Guia Lopes da Laguna")).toBe("guia lopes da laguna");
  });
});

describe("where the entity lands", () => {
  it("the stored coordinate of the legacy entity comes first", () => {
    const local = resolveLocalDaEntidade(entidade({ legacyId: 42, cidade: "Campo Grande" }), dados);
    expect(local).toMatchObject({ lat: -20.37, lon: -51.42, ibge: 5007950, fonte: "entidade" });
  });

  it("a legacy entity without a stored address falls back to the city's municipality", () => {
    const local = resolveLocalDaEntidade(entidade({ legacyId: 7, cidade: "Dourados" }), dados);
    expect(local).toMatchObject({ ibge: 5003702, fonte: "municipio" });
  });

  it("without a stored coordinate, matches the city to the municipality", () => {
    const local = resolveLocalDaEntidade(entidade({ cidade: "DOURADOS", uf: "ms" }), dados);
    expect(local).toMatchObject({ ibge: 5003702, lat: -22.2231, fonte: "municipio" });
  });

  it("a city in another state or unknown stays without a location", () => {
    expect(resolveLocalDaEntidade(entidade({ cidade: "Curitiba", uf: "PR" }), dados)).toBeNull();
    expect(resolveLocalDaEntidade(entidade({ cidade: "Cidade Nova", uf: "MS" }), dados)).toBeNull();
    expect(resolveLocalDaEntidade(entidade({ cidade: null, uf: null }), dados)).toBeNull();
  });
});

describe("map", () => {
  it("sums the entities of the same city into a single point, with the total counter", () => {
    const mapa = buildMapa({
      entidades: [
        entidade({ id: "a", nome: "Prefeitura de Campo Grande", abertos: 3, urgentes: 1 }),
        entidade({ id: "b", nome: "Câmara de Campo Grande", abertos: 2 }),
        entidade({ id: "c", nome: "Prefeitura de Dourados", cidade: "Dourados", abertos: 5 }),
      ],
      backups: [],
      ...dados,
    });
    const campoGrande = mapa.pontos.find((p) => p.ibge === 5002704)!;
    expect(campoGrande.abertos).toBe(5);
    expect(campoGrande.urgentes).toBe(1);
    expect(campoGrande.entidades.map((e) => e.nome)).toEqual(["Prefeitura de Campo Grande", "Câmara de Campo Grande"]);
    expect(mapa.total_abertos).toBe(10);
    expect(mapa.total_urgentes).toBe(1);
  });

  it("orders the points and the top entities by the volume of open issues", () => {
    const mapa = buildMapa({
      entidades: [
        entidade({ id: "a", nome: "Campo Grande", abertos: 1 }),
        entidade({ id: "b", nome: "Dourados", cidade: "Dourados", abertos: 7 }),
      ],
      backups: [],
      ...dados,
    });
    expect(mapa.pontos.map((p) => p.cidade)).toEqual(["Dourados", "Campo Grande"]);
    expect(mapa.top_entidades[0]).toMatchObject({ nome: "Dourados", abertos: 7 });
  });

  it("an entity with no known city goes to the sidebar list, with its issues", () => {
    const mapa = buildMapa({
      entidades: [entidade({ id: "z", nome: "Consórcio", cidade: "Cuiabá", uf: "MT", abertos: 4 })],
      backups: [],
      ...dados,
    });
    expect(mapa.pontos).toEqual([]);
    expect(mapa.sem_localizacao).toEqual([
      { id: "z", nome: "Consórcio", cidade: "Cuiabá", uf: "MT", abertos: 4, urgentes: 0 },
    ]);
  });

  it("marks on the point and on the entity whoever has an overdue backup", () => {
    const mapa = buildMapa({
      entidades: [
        entidade({ id: "a", nome: "Campo Grande", abertos: 1 }),
        entidade({ id: "b", nome: "Dourados", cidade: "Dourados" }),
      ],
      backups: [
        {
          entity_id: "a",
          entidade: "Campo Grande",
          sistema: "Integração",
          ultimo_em: null,
          dias: 9,
          gravidade: "critico",
        },
      ],
      ...dados,
    });
    const campoGrande = mapa.pontos.find((p) => p.cidade === "Campo Grande")!;
    expect(campoGrande.backups_atrasados).toBe(1);
    expect(campoGrande.entidades[0]!.backup_atrasado).toBe(true);
    expect(mapa.pontos.find((p) => p.cidade === "Dourados")!.backups_atrasados).toBe(0);
  });

  it("marks the entity with an offline server and counts it on the point; without information it stays neutral", () => {
    const mapa = buildMapa({
      entidades: [
        entidade({ id: "a", nome: "Campo Grande", abertos: 1 }),
        entidade({ id: "b", nome: "Dourados", cidade: "Dourados" }),
      ],
      backups: [],
      servidores: [{ entityId: "a", online: false }],
      ...dados,
    });
    const campoGrande = mapa.pontos.find((p) => p.cidade === "Campo Grande")!;
    expect(campoGrande.servidores_offline).toBe(1);
    expect(campoGrande.entidades[0]!.servidor).toBe("offline");
    expect(mapa.pontos.find((p) => p.cidade === "Dourados")!.entidades[0]!.servidor).toBeNull();
  });
});
