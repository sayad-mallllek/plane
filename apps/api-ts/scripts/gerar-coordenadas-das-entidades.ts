/**
 * Rewrites `src/modules/painel-tv/mapa/dados/entidades-legado.json`, the file
 * that says, for each entity migrated from the service desk, its code in the desktop service desk and
 * where it sits on the map.
 *
 * Two origins, one file:
 *  - `<intranet>.entidades`: the translation `entidades_id` → `entidades_sac_desktop_id`.
 *    Plane stores the first (`entities.legacy_id`); the backup, the
 *    bservers gateway and the server monitor speak the second.
 *  - `servermonitor.psm_adresses`: the address of each entity, with a MySQL
 *    POINT (longitude = ST_X, latitude = ST_Y).
 *
 * They are LOCATION and REGISTRATION data: a city does not move and a legacy
 * code never changes, so the versioned copy is enough and the map panel does not
 * depend on the legacy MySQL to draw. Run again when new entities
 * are registered in the legacy.
 *
 * Usage (read-only, password only in the environment):
 *   LEGACY_MONITOR_DB_URL=mysql://user:password@host:3306/servermonitor \
 *   LEGACY_INTRANET_DB=quality_site_dev \
 *   bun run scripts/gerar-coordenadas-das-entidades.ts
 */

import { writeFileSync } from "fs";
import path from "path";
import mysql from "mysql2/promise";

const NOME_DE_BASE = /^[A-Za-z0-9_]+$/;

const DESTINO = path.join(
  import.meta.dir,
  "..",
  "src",
  "modules",
  "painel-tv",
  "mapa",
  "dados",
  "entidades-legado.json"
);

type Linha = {
  legacy_id: number;
  sac: number;
  city: string | null;
  state: string | null;
  city_id: number | null;
  lat: number | null;
  lon: number | null;
};

const arredonda = (valor: number) => Math.round(valor * 1e6) / 1e6;

async function main() {
  const url = process.env.LEGACY_MONITOR_DB_URL?.trim();
  if (!url) throw new Error("Defina LEGACY_MONITOR_DB_URL (mysql://...@host:3306/servermonitor).");
  const intranetDb = process.env.LEGACY_INTRANET_DB?.trim() || "quality_site_dev";
  if (!NOME_DE_BASE.test(intranetDb)) throw new Error(`Invalid intranet database: ${intranetDb}`);

  const conexao = await mysql.createConnection({ uri: url, ssl: undefined });
  // Every legacy entity comes in, with or without an address: the service desk code is what
  // links the entity to the backup and to the servers gateway.
  const [linhas] = await conexao.query(`
    SELECT e.entidades_id AS legacy_id,
           e.entidades_sac_desktop_id AS sac,
           a.city, a.state, a.city_id,
           ST_Y(a.coordenadas) AS lat,
           ST_X(a.coordenadas) AS lon
      FROM ${intranetDb}.entidades e
      LEFT JOIN psm_adresses a
        ON a.address_sac_id = e.entidades_sac_desktop_id AND a.coordenadas IS NOT NULL
     WHERE e.entidades_sac_desktop_id > 0
     ORDER BY e.entidades_id ASC, a.address_id ASC`);
  await conexao.end();

  const entidades: Record<string, unknown> = {};
  for (const linha of linhas as Linha[]) {
    const chave = String(linha.legacy_id);
    // The first address of each entity is the one that counts: the table has branches.
    if (entidades[chave]) continue;
    entidades[chave] = {
      sac: Number(linha.sac),
      lat: linha.lat === null ? null : arredonda(Number(linha.lat)),
      lon: linha.lon === null ? null : arredonda(Number(linha.lon)),
      cidade: linha.city?.trim() ?? "",
      uf: linha.state?.trim().toUpperCase() ?? "",
      ibge: linha.city_id ?? null,
    };
  }

  const ordenadas = Object.fromEntries(Object.entries(entidades).toSorted(([a], [b]) => Number(a) - Number(b)));
  writeFileSync(DESTINO, `${JSON.stringify(ordenadas, null, 1)}\n`, "utf-8");
  const comCoordenada = Object.values(ordenadas).filter((e) => (e as { lat: number | null }).lat !== null).length;
  console.log(
    `[entidades-legado] ${Object.keys(ordenadas).length} entities (${comCoordenada} with coordinates) in ${DESTINO}`
  );
}

main().catch((erro) => {
  console.error("[entidades-legado] failed:", erro);
  process.exit(1);
});
