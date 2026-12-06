/**
 * Pure rules of the ticket map. No React, no Leaflet: it is possible to
 * test the spacing of the cities and the fall back to the fallback drawing without
 * any browser.
 */

/**
 * Marker radius by volume: discreet, so the map shows underneath, and
 * just enough for the number to fit inside.
 */
export function readRaioDoMarcador(abertos: number): number {
  if (abertos >= 100) return 13;
  if (abertos >= 10) return 11;
  return 10;
}

export type PontoNoMapa = { chave: string; lat: number; lon: number };
export type PosicaoDoPonto = { lat: number; lon: number };

export type LimitesDoMapa = { sul: number; oeste: number; norte: number; leste: number };

const isDentro = (ponto: PontoNoMapa, limites: LimitesDoMapa) =>
  ponto.lat >= limites.sul && ponto.lat <= limites.norte && ponto.lon >= limites.oeste && ponto.lon <= limites.leste;

/**
 * What the TV frames: the cities with an entity, not the state polygon. The
 * tips of MS (Sonora to the north, Mundo Novo to the south) have no client and the
 * whole state made everything small. A city outside the state (MT registration)
 * does not pull the framing; with fewer than two cities, the state applies.
 */
export function readLimitesDoEnquadramento(pontos: PontoNoMapa[], estado: LimitesDoMapa): LimitesDoMapa {
  const dentro = pontos.filter((ponto) => isDentro(ponto, estado));
  if (dentro.length < 2) return estado;
  const lats = dentro.map((p) => p.lat);
  const lons = dentro.map((p) => p.lon);
  return { sul: Math.min(...lats), oeste: Math.min(...lons), norte: Math.max(...lats), leste: Math.max(...lons) };
}

/**
 * How far apart two cities must be for the two markers to fit side by
 * side on the MS map on the TV. In degrees, which is the unit of the registration: 0.16° is
 * about 17 km, enough for the small markers not to overlap.
 */
export const DISTANCIA_MINIMA_EM_GRAUS = 0.16;

const TAU = Math.PI * 2;

/** Stable order: the drawing must not change because the API returned another order. */
const porChave = (a: PontoNoMapa, b: PontoNoMapa) => a.chave.localeCompare(b.chave);

const distanciaEmGraus = (a: PontoNoMapa, b: PontoNoMapa) => Math.hypot(a.lat - b.lat, a.lon - b.lon);

/** Cities that fall almost in the same place, grouped around the first one. */
function groupPontosProximos(pontos: PontoNoMapa[], distanciaMinima: number): PontoNoMapa[][] {
  // The copy is local and born here: sorting in place touches nothing outside.
  // oxlint-disable-next-line unicorn/no-array-sort
  const pendentes = [...pontos].sort(porChave);
  const grupos: PontoNoMapa[][] = [];

  while (pendentes.length > 0) {
    const ancora = pendentes.shift()!;
    const grupo = [ancora];
    for (let i = pendentes.length - 1; i >= 0; i -= 1) {
      if (distanciaEmGraus(ancora, pendentes[i]!) >= distanciaMinima) continue;
      grupo.unshift(...pendentes.splice(i, 1));
    }
    // oxlint-disable-next-line unicorn/no-array-sort
    grupos.push(grupo.sort(porChave));
  }
  return grupos;
}

/**
 * Where to DRAW each city. Neighboring cities (Campo Grande and Sidrolândia,
 * Dourados and Itaporã) overlap on the map and one marker disappears inside the other;
 * here they become a rosette around the middle point, without losing the region.
 *
 * The registration does not change: only the drawing position.
 */
export function spreadPontosProximos(pontos: PontoNoMapa[], distanciaMinima: number): Map<string, PosicaoDoPonto> {
  const posicoes = new Map<string, PosicaoDoPonto>();

  for (const grupo of groupPontosProximos(pontos, distanciaMinima)) {
    if (grupo.length === 1) {
      posicoes.set(grupo[0]!.chave, { lat: grupo[0]!.lat, lon: grupo[0]!.lon });
      continue;
    }
    const meioLat = grupo.reduce((soma, p) => soma + p.lat, 0) / grupo.length;
    const meioLon = grupo.reduce((soma, p) => soma + p.lon, 0) / grupo.length;
    grupo.forEach((ponto, indice) => {
      const angulo = (indice / grupo.length) * TAU;
      posicoes.set(ponto.chave, {
        lat: meioLat + distanciaMinima * Math.sin(angulo),
        lon: meioLon + distanciaMinima * Math.cos(angulo),
      });
    });
  }

  return posicoes;
}

export const FONTES_DO_MAPA = ["tiles", "reserva"] as const;
export type FonteDoMapa = (typeof FONTES_DO_MAPA)[number];

/** Consecutive tile errors, at the start, that are enough to give up on the tiles. */
export const ERROS_ATE_A_RESERVA = 3;

export type EstadoDosTiles = { isOnline: boolean; tilesCarregados: number; errosDeTile: number };

/**
 * The TV may be on a network with no internet access, and then the tile map
 * turns gray right there. When the tiles do not come, the panel falls back to the
 * fallback drawing, which is made with the GeoJSON from the repository.
 *
 * A tile that has already painted holds the map: an error after that is a coverage hole at
 * that zoom, not a dropped network, and blanking the whole screen because of it would be worse.
 */
export function readFonteDoMapa(estado: EstadoDosTiles): FonteDoMapa {
  if (!estado.isOnline) return "reserva";
  if (estado.tilesCarregados > 0) return "tiles";
  if (estado.errosDeTile >= ERROS_ATE_A_RESERVA) return "reserva";
  return "tiles";
}

/** Ring in lat/lon, which is the order Leaflet reads (GeoJSON comes the other way around). */
export type AnelDoLeaflet = [number, number][];

/** The whole world, minus the poles, where Mercator goes to infinity. */
export const ANEL_DO_MUNDO: AnelDoLeaflet = [
  [-89, -180],
  [-89, 180],
  [89, 180],
  [89, -180],
];

type GeometriaDaMalha = { type: string; coordinates: unknown };
type FeicaoDaMalha = { geometry?: GeometriaDaMalha | null };
type MalhaDeMunicipios = { features?: FeicaoDaMalha[] };

/** Each GeoJSON geometry type knows how to deliver its own rings. */
const ANEIS_DA_GEOMETRIA: Record<string, (coordenadas: unknown) => number[][][]> = {
  Polygon: (coordenadas) => coordenadas as number[][][],
  MultiPolygon: (coordenadas) => (coordenadas as number[][][][]).flat(),
};

/** All the rings of the mesh, from Polygon and MultiPolygon, in [lon, lat]. */
export function readAneisDaMalha(malha: unknown): number[][][] {
  const feicoes = (malha as MalhaDeMunicipios | null)?.features ?? [];
  return feicoes.flatMap((feicao) => {
    const geometria = feicao.geometry;
    if (!geometria) return [];
    return ANEIS_DA_GEOMETRIA[geometria.type]?.(geometria.coordinates) ?? [];
  });
}

/**
 * Mask that darkens what is OUTSIDE the state: a rectangle the size of the
 * world with each municipality cut out as a hole. With Leaflet's "evenodd"
 * fill rule, municipalities that merely touch each other do not reopen the
 * neighbor's hole, so the cutout takes the shape of the whole state.
 */
export function buildMascaraDeFora(aneis: number[][][]): AnelDoLeaflet[] {
  return [ANEL_DO_MUNDO, ...readBuracosDaMalha(aneis)];
}

/** The same rings of the mesh, already in lat/lon, to draw the municipal grid. */
export const readBuracosDaMalha = (aneis: number[][][]): AnelDoLeaflet[] =>
  aneis.map((anel) => anel.map(([lon, lat]) => [lat!, lon!] as [number, number]));

/** The edge is the same in both directions: the border belongs to both neighbors. */
const buildChaveDaAresta = (a: number[], b: number[]): string =>
  // oxlint-disable-next-line unicorn/no-array-sort
  [`${a[0]},${a[1]}`, `${b[0]},${b[1]}`].sort().join("|");

/**
 * The outline of the STATE, taken from the municipality mesh: an edge that appears in one
 * municipality is only a border with whoever is outside; an edge that appears in two is an
 * internal border. Comes out as a list of segments, which Leaflet draws in a
 * single stroke.
 *
 * It works because the coordinates in the file are rounded to 3 places, and
 * so the shared border matches character by character.
 */
export function readContornoDoEstado(aneis: number[][][]): AnelDoLeaflet[] {
  const arestas = new Map<string, { vezes: number; segmento: AnelDoLeaflet }>();

  for (const anel of aneis) {
    for (let i = 0; i < anel.length - 1; i += 1) {
      const de = anel[i]!;
      const para = anel[i + 1]!;
      const chave = buildChaveDaAresta(de, para);
      const achada = arestas.get(chave);
      if (achada) {
        achada.vezes += 1;
        continue;
      }
      arestas.set(chave, {
        vezes: 1,
        segmento: [
          [de[1]!, de[0]!],
          [para[1]!, para[0]!],
        ],
      });
    }
  }

  return [...arestas.values()].filter((aresta) => aresta.vezes === 1).map((aresta) => aresta.segmento);
}
