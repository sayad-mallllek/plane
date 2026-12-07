/**
 * Overdue backups of the map panel: the legacy rules (integration database
 * system, date in the legacy timezone, midnight cutoff) and the list the
 * sidebar shows. Pure — no MySQL.
 */
import { describe, expect, it } from "bun:test";
import {
  buildAtrasadosDoLegado,
  buildStaleSince,
  normalizeSistemaBackup,
  parseDataHoraLegado,
  readUltimoEnvioPorPar,
  buildCodigoPorSac,
  ENTIDADES_FORA_DO_BACKUP,
  NOMES_FIXOS_DOS_SISTEMAS,
} from "@modules/painel-tv/backups/legado";
import { buildBackupsAtrasados } from "@modules/painel-tv/backups/atrasados";

const AGORA = new Date("2026-09-22T15:00:00.000Z");
const TZ = "-04:00";

describe("legacy rules", () => {
  it("every integration database system counts as system 8", () => {
    for (const sistema of ["8", "9", "10", "11", "12", "13", "15", "18", "21", "22", "23"]) {
      expect(normalizeSistemaBackup(sistema)).toBe("8");
    }
    expect(normalizeSistemaBackup("3")).toBe("3");
  });

  it("the MySQL date is read in the legacy timezone", () => {
    expect(parseDataHoraLegado("2022-12-01 09:31:54", TZ)).toBe("2022-12-01T13:31:54.000Z");
    expect(parseDataHoraLegado("0000-00-00 00:00:00", TZ)).toBeNull();
    expect(parseDataHoraLegado("sem data", TZ)).toBeNull();
  });

  it("overdue is whatever has not arrived since yesterday's local midnight", () => {
    expect(buildStaleSince(AGORA, 1, TZ).toISOString()).toBe("2026-09-21T04:00:00.000Z");
    expect(buildStaleSince(AGORA, 3, TZ).toISOString()).toBe("2026-09-19T04:00:00.000Z");
  });

  it("keeps one submission per entity and system: the most recent", () => {
    const ultimos = readUltimoEnvioPorPar([
      { id: "1", id_entidade: "7", id_sistema: "9", datahora_envio: "2022-11-30 08:00:00" },
      { id: "2", id_entidade: "7", id_sistema: "11", datahora_envio: "2022-12-01 09:00:00" },
      { id: "3", id_entidade: "7", id_sistema: "3", datahora_envio: "2022-10-01 09:00:00" },
    ]);
    expect([...ultimos.keys()].toSorted()).toEqual(["7|3", "7|8"]);
    expect(ultimos.get("7|8")!.id).toBe("2");
  });
});

describe("overdue from the legacy MySQL", () => {
  const entidades = [
    { id: "uuid-a", nome: "Prefeitura de Selvíria", legacyId: 42, sacCode: 204 },
    { id: "uuid-b", nome: "Câmara de Corguinho", legacyId: 7, sacCode: 12 },
    { id: "uuid-c", nome: "Entidade nova do Plane", legacyId: null, sacCode: null },
  ];
  const codigoPorLegado = new Map([
    [42, "204"],
    [7, "12"],
  ]);
  const nomes = new Map([["3", "SIART"]]);

  const atrasados = (envios: { id: string; id_entidade: string; id_sistema: string; datahora_envio: string }[]) =>
    buildAtrasadosDoLegado({
      entidades,
      codigoPorLegado,
      envios,
      nomes,
      staleSince: buildStaleSince(AGORA, 1, TZ),
      tz: TZ,
    });

  it("without the intranet, the code is the sacCode stored on the entity (not the legacy id) and the names are the fixed ones", () => {
    const identidade = buildCodigoPorSac(entidades);
    expect([...identidade.entries()]).toEqual([
      [42, "204"],
      [7, "12"],
    ]);
    expect(NOMES_FIXOS_DOS_SISTEMAS.get("1")).toBe("Contabilidade");
    expect(NOMES_FIXOS_DOS_SISTEMAS.get("3")).toBe("ARH");
    expect(NOMES_FIXOS_DOS_SISTEMAS.get("4")).toBe("SIART");
    const lista = buildAtrasadosDoLegado({
      entidades,
      codigoPorLegado: identidade,
      envios: [{ id: "1", id_entidade: "204", id_sistema: "3", datahora_envio: "2022-12-01 09:31:54" }],
      nomes: NOMES_FIXOS_DOS_SISTEMAS,
      staleSince: buildStaleSince(AGORA, 1, TZ),
      tz: TZ,
    });
    expect(lista.map((l) => [l.entityId, l.sistema])).toEqual([["uuid-a", "ARH"]]);
  });

  it("links the submission to the Plane entity by the SAC code and names the system", () => {
    const lista = atrasados([
      { id: "1", id_entidade: "204", id_sistema: "9", datahora_envio: "2022-12-01 09:31:54" },
      { id: "2", id_entidade: "12", id_sistema: "3", datahora_envio: "2022-10-01 09:31:54" },
    ]);
    expect(lista).toEqual([
      {
        entityId: "uuid-a",
        entidade: "Prefeitura de Selvíria",
        sistema: "Integração",
        ultimoEm: "2022-12-01T13:31:54.000Z",
      },
      { entityId: "uuid-b", entidade: "Câmara de Corguinho", sistema: "SIART", ultimoEm: "2022-10-01T13:31:54.000Z" },
    ]);
  });

  it("today's backup does not enter the list", () => {
    const hoje = atrasados([{ id: "1", id_entidade: "204", id_sistema: "3", datahora_envio: "2026-09-22 08:00:00" }]);
    expect(hoje).toEqual([]);
  });

  it("a submission from an entity that does not exist in Plane is ignored", () => {
    expect(
      atrasados([{ id: "1", id_entidade: "999", id_sistema: "3", datahora_envio: "2020-01-01 08:00:00" }])
    ).toEqual([]);
  });

  it("an entity from the legacy report's fixed list (Quality, tests) stays out of the overdue list", () => {
    expect(ENTIDADES_FORA_DO_BACKUP.has("79")).toBe(true);
    const fora = buildAtrasadosDoLegado({
      entidades: [{ id: "uuid-q", nome: "Quality Sistemas", legacyId: 1, sacCode: 79 }],
      codigoPorLegado: new Map([[1, "79"]]),
      envios: [{ id: "1", id_entidade: "79", id_sistema: "3", datahora_envio: "2020-01-01 08:00:00" }],
      nomes: NOMES_FIXOS_DOS_SISTEMAS,
      staleSince: buildStaleSince(AGORA, 1, TZ),
      tz: TZ,
    });
    expect(fora).toEqual([]);
  });

  it("a system outside the panel's four does not count as a backup", () => {
    const lista = atrasados([{ id: "1", id_entidade: "204", id_sistema: "77", datahora_envio: "2020-01-01 08:00:00" }]);
    expect(lista).toEqual([]);
  });

  it("the overdue status belongs to the ENTITY: one system up to date is enough, even with another stopped for years", () => {
    const lista = atrasados([
      { id: "1", id_entidade: "204", id_sistema: "3", datahora_envio: "2026-09-22 08:00:00" },
      { id: "2", id_entidade: "204", id_sistema: "4", datahora_envio: "2020-01-01 08:00:00" },
    ]);
    expect(lista).toEqual([]);
  });

  it("with all systems stopped, the entity's most recent submission and its system count", () => {
    const lista = atrasados([
      { id: "1", id_entidade: "204", id_sistema: "4", datahora_envio: "2022-10-01 09:31:54" },
      { id: "2", id_entidade: "204", id_sistema: "3", datahora_envio: "2022-12-01 09:31:54" },
    ]);
    expect(lista).toEqual([
      {
        entityId: "uuid-a",
        entidade: "Prefeitura de Selvíria",
        sistema: "SIART",
        ultimoEm: "2022-12-01T13:31:54.000Z",
      },
    ]);
  });
});

describe("sidebar list", () => {
  const atraso = (dias: number, entidade: string) => ({
    entityId: entidade,
    entidade,
    sistema: "Integração",
    ultimoEm: new Date(AGORA.getTime() - dias * 86_400_000).toISOString(),
  });

  it("sorts from most to least overdue and cuts at the limit, but counts the total", () => {
    const lista = buildBackupsAtrasados([atraso(2, "A"), atraso(40, "B"), atraso(9, "C")], {
      agora: AGORA,
      limite: 2,
    });
    expect(lista.total).toBe(3);
    expect(lista.itens.map((i) => i.entidade)).toEqual(["B", "C"]);
    expect(lista.itens[0]).toMatchObject({ dias: 40, gravidade: "critico", sistema: "Integração" });
  });

  it("classifies severity by the size of the delay", () => {
    const lista = buildBackupsAtrasados([atraso(2, "A"), atraso(6, "B"), atraso(30, "C")], { agora: AGORA });
    expect(lista.itens.map((i) => i.gravidade)).toEqual(["critico", "alerta", "atencao"]);
  });

  it("without a submission date, the delay is unknown and the entity comes first", () => {
    const lista = buildBackupsAtrasados(
      [atraso(3, "A"), { entityId: "B", entidade: "B", sistema: "SIART", ultimoEm: null }],
      { agora: AGORA }
    );
    expect(lista.itens[0]).toMatchObject({ entidade: "B", dias: null, gravidade: "critico", ultimo_em: null });
  });

  it("an empty list is an empty list (the screen shows 'Sem dados de backup')", () => {
    expect(buildBackupsAtrasados([], { agora: AGORA })).toEqual({ total: 0, itens: [] });
  });
});
