/**
 * The Mato Grosso do Sul map of the TV panel, with Leaflet.
 *
 * The base is the **Esri World Topo Map**: colored terrain map, with rivers,
 * relief shading and vegetation. On a TV, from afar, it is what gives the panel
 * the look of a real map; a streets-only map is white and empty in the interior
 * of MS, and the previous flat drawing said nothing about the region. The tile is
 * darkened by CSS to coexist with the dark panel (see `mapa-do-painel.css`).
 *
 * What is OUTSIDE the state is darkened by a mask, and the MS outline
 * is drawn on top: the state stands out, and the rest still serves as a reference.
 *
 * Without internet, the tiles do not arrive and the TV would be left with a gray rectangle. That is
 * why the component watches `tileerror`, the clock and `navigator.onLine`, and falls back
 * to `MapaDeReserva` (SVG from the versioned GeoJSON) when the map does not come.
 *
 * The provider attribution is mandatory and stays in the corner, via the Leaflet control.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import * as L from "leaflet";
// A stylesheet is a side effect by nature: there is nothing to assign.
/* oxlint-disable-next-line import/no-unassigned-import */
import "leaflet/dist/leaflet.css";
/* oxlint-disable-next-line import/no-unassigned-import */
import "./mapa-do-painel.css";
import { COR_DA_FAIXA, FUNDO_DO_PAINEL, STATUS } from "../cores";
import { readFaixaDoVolume } from "../painel-helpers";
import { MapaDeReserva } from "./mapa-de-reserva";
import {
  DISTANCIA_MINIMA_EM_GRAUS,
  ERROS_ATE_A_RESERVA,
  buildMascaraDeFora,
  readAneisDaMalha,
  readBuracosDaMalha,
  readContornoDoEstado,
  readFonteDoMapa,
  readLimitesDoEnquadramento,
  readRaioDoMarcador,
  spreadPontosProximos,
  type EstadoDosTiles,
  type LimitesDoMapa,
} from "./mapa-helpers";
import type { TPontoDoMapa } from "./mapa-tv";

/**
 * Esri's National Geographic: the most colorful of the public terrain maps
 * (green, ochre, shaded relief, blue hydrography) and legible from afar. The
 * World Topo was too pale on the TV.
 */
const TERRENO = {
  url: "https://server.arcgisonline.com/ArcGIS/rest/services/NatGeo_World_Map/MapServer/tile/{z}/{y}/{x}",
  atribuicao: "Esri, National Geographic, Garmin, HERE, UNEP-WCMC, USGS, NASA, ESA, METI, NRCAN, GEBCO, NOAA",
  zoomMaximo: 14,
};

/**
 * Highways over the terrain: the National Geographic barely draws
 * roads at this scale, and the BRs linking the cities are what the team uses
 * to find its bearings. The Esri layer is transparent, made to overlay.
 */
const RODOVIAS = {
  url: "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}",
  zoomMaximo: 14,
  /**
   * At the state scale Esri only draws the federal ones. Requesting the tile TWO
   * levels up and drawing it at a quarter of the size brings in the state ones
   * (Nioaque to Guia Lopes, for example) without changing the framing.
   */
  niveisAcima: 2,
};

const toLimites = (limites: L.LatLngBounds): LimitesDoMapa => ({
  sul: limites.getSouth(),
  oeste: limites.getWest(),
  norte: limites.getNorth(),
  leste: limites.getEast(),
});

/** Margin around the state: the map does not wander outside MS. */
const FOLGA_DOS_LIMITES = 0.12;

/** A tile that does not arrive in 8 s is a network with no access, not slowness. */
const ESPERA_PELOS_TILES_MS = 8_000;

const TILES_NO_COMECO: EstadoDosTiles = { isOnline: true, tilesCarregados: 0, errosDeTile: 0 };

type Props = { pontos: TPontoDoMapa[]; destacado: string | null };

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

/** The entity name is registration text and goes into raw `divIcon` HTML. */
const escapeHtml = (texto: string): string => texto.replace(/[&<>"]/g, (caractere) => ESCAPES[caractere]!);

const corDoPonto = (ponto: TPontoDoMapa): string =>
  ponto.servidores_offline > 0 ? STATUS.critico : COR_DA_FAIXA[readFaixaDoVolume(ponto.abertos)];

/** The marker is HTML: Leaflet only knows how to inject a string into `divIcon`. */
function buildHtmlDoMarcador(ponto: TPontoDoMapa, emDestaque: boolean): string {
  const raio = readRaioDoMarcador(ponto.abertos);
  const estilo = [
    `--diametro:${raio * 2}px`,
    `--cor:${corDoPonto(ponto)}`,
    `--cor-critica:${STATUS.critico}`,
    `--cor-de-atencao:${STATUS.atencao}`,
    `--tamanho-do-numero:${ponto.abertos >= 100 ? "0.68rem" : "0.78rem"}`,
  ].join(";");

  return [
    `<div class="marcador-do-mapa${emDestaque ? " marcador-do-mapa--destaque" : ""}" style="${estilo}">`,
    ponto.urgentes > 0 ? `<span class="marcador-do-mapa__pulso"></span>` : "",
    `<span class="marcador-do-mapa__bolha">${ponto.abertos}</span>`,
    ponto.backups_atrasados > 0 ? `<span class="marcador-do-mapa__selo">B</span>` : "",
    `<span class="marcador-do-mapa__rotulo">${escapeHtml(ponto.cidade)}</span>`,
    `</div>`,
  ].join("");
}

const AVISOS_DA_ENTIDADE: { when: (e: TPontoDoMapa["entidades"][number]) => boolean; texto: string; cor: string }[] = [
  { when: (e) => e.servidor === "offline", texto: "server offline", cor: STATUS.critico },
  { when: (e) => e.backup_atrasado, texto: "overdue backup", cor: STATUS.atencao },
];

const buildAvisosDaEntidade = (entidade: TPontoDoMapa["entidades"][number]): string =>
  AVISOS_DA_ENTIDADE.filter((aviso) => aviso.when(entidade))
    .map((aviso) => ` <b style="color:${aviso.cor}">${aviso.texto}</b>`)
    .join("");

/** City detail card, entity by entity. */
function buildHtmlDoCartao(ponto: TPontoDoMapa): string {
  const linhas = ponto.entidades
    .slice(0, 6)
    .map(
      (entidade) =>
        `<div class="cartao-do-mapa__linha">${entidade.abertos} ${escapeHtml(entidade.nome)}${buildAvisosDaEntidade(entidade)}</div>`
    )
    .join("");
  return `<div class="cartao-do-mapa__titulo">${escapeHtml(`${ponto.cidade}/${ponto.uf}`)}</div>${linhas}`;
}

function MapaComTerreno({
  pontos,
  destacado,
  onTileCarregado,
  onTileComErro,
}: Props & { onTileCarregado: () => void; onTileComErro: () => void }) {
  const caixa = useRef<HTMLDivElement>(null);
  const marcadores = useRef<L.LayerGroup | null>(null);
  const limitesDoEstado = useRef<L.LatLngBounds | null>(null);
  const mapaVivo = useRef<L.Map | null>(null);
  // The framing follows the cities, and the map effect cannot depend on
  // `pontos` (it would recreate Leaflet on every update): the list lives in a ref.
  const pontosRef = useRef(pontos);
  pontosRef.current = pontos;
  const [isDesenhado, setDesenhado] = useState(false);

  const enquadrar = (alvo: L.Map, pontosAtuais: TPontoDoMapa[]) => {
    const estado = limitesDoEstado.current;
    if (!estado) return;
    const limites = readLimitesDoEnquadramento(pontosAtuais, toLimites(estado));
    alvo.fitBounds(
      [
        [limites.sul, limites.oeste],
        [limites.norte, limites.leste],
      ],
      { padding: [28, 28], animate: false }
    );
  };

  useEffect(() => {
    const no = caixa.current;
    if (!no) return undefined;
    let vivo = true;

    const mapa = L.map(no, {
      // The TV has no pointer or keyboard: everything Leaflet offers in terms of
      // interaction would only make the screen move out of place with nobody to put it back.
      zoomControl: false,
      dragging: false,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      touchZoom: false,
      boxZoom: false,
      keyboard: false,
      zoomSnap: 0.1,
      maxBoundsViscosity: 1,
      center: [-20.5, -54.6],
      zoom: 6,
    });

    const terreno = L.tileLayer(TERRENO.url, {
      attribution: TERRENO.atribuicao,
      maxZoom: TERRENO.zoomMaximo,
      keepBuffer: 4,
    });
    terreno.on("tileload", onTileCarregado);
    terreno.on("tileerror", onTileComErro);
    terreno.addTo(mapa);
    // Own panel: the roads gain contrast in CSS without darkening the terrain.
    mapa.createPane("rodovias").style.zIndex = "350";
    L.tileLayer(RODOVIAS.url, {
      pane: "rodovias",
      maxZoom: RODOVIAS.zoomMaximo,
      tileSize: 256 / 2 ** RODOVIAS.niveisAcima,
      zoomOffset: RODOVIAS.niveisAcima,
      keepBuffer: 2,
      opacity: 0.95,
      updateWhenIdle: true,
    }).addTo(mapa);

    marcadores.current = L.layerGroup().addTo(mapa);
    mapaVivo.current = mapa;

    void import("./dados/ms-municipios.geo.json").then((modulo) => {
      if (!vivo) return undefined;
      const aneis = readAneisDaMalha(modulo.default);

      L.polygon(buildMascaraDeFora(aneis), {
        stroke: false,
        fillColor: FUNDO_DO_PAINEL,
        fillOpacity: 0.78,
        interactive: false,
      }).addTo(mapa);

      // The municipal grid gives texture and helps locate the city without reading the name.
      L.polyline(readBuracosDaMalha(aneis), {
        color: "#ffffff",
        weight: 0.5,
        opacity: 0.16,
        interactive: false,
      }).addTo(mapa);

      const contorno = L.polyline(readContornoDoEstado(aneis), {
        color: "#ffffff",
        weight: 2,
        opacity: 0.7,
        interactive: false,
      }).addTo(mapa);

      limitesDoEstado.current = contorno.getBounds();
      mapa.setMaxBounds(limitesDoEstado.current.pad(FOLGA_DOS_LIMITES));
      enquadrar(mapa, pontosRef.current);
      setDesenhado(true);
      return undefined;
    });

    // The panel is born inside a flex and can measure zero when the map is
    // created: re-framing on each new measurement prevents the TV from opening with the state
    // cut off or lost in the corner.
    const observador = new ResizeObserver(() => {
      mapa.invalidateSize();
      enquadrar(mapa, pontosRef.current);
    });
    observador.observe(no);

    return () => {
      vivo = false;
      observador.disconnect();
      marcadores.current = null;
      mapaVivo.current = null;
      mapa.remove();
    };
  }, [onTileCarregado, onTileComErro]);

  useEffect(() => {
    const camada = marcadores.current;
    if (!camada) return;
    camada.clearLayers();

    if (mapaVivo.current) enquadrar(mapaVivo.current, pontos);

    const posicoes = spreadPontosProximos(pontos, DISTANCIA_MINIMA_EM_GRAUS);
    for (const ponto of pontos) {
      const lugar = posicoes.get(ponto.chave) ?? { lat: ponto.lat, lon: ponto.lon };
      const raio = readRaioDoMarcador(ponto.abertos);
      L.marker([lugar.lat, lugar.lon], {
        icon: L.divIcon({
          className: "",
          html: buildHtmlDoMarcador(ponto, destacado === ponto.chave),
          iconSize: [raio * 2, raio * 2],
          iconAnchor: [raio, raio],
        }),
        keyboard: false,
        riseOnHover: true,
        title: `${ponto.cidade}: ${ponto.abertos} open ticket(s)`,
      })
        .bindTooltip(buildHtmlDoCartao(ponto), {
          className: "cartao-do-mapa",
          direction: "top",
          offset: [0, -raio],
        })
        .addTo(camada);
    }
  }, [pontos, destacado, isDesenhado]);

  return <div ref={caixa} className="mapa-do-painel" role="img" aria-label="Map of Mato Grosso do Sul" />;
}

/**
 * Chooses between the terrain map and the fallback drawing, and does not go back
 * by itself: a TV that kept switching maps on every lost tile would tire
 * more than a simple map.
 */
export function MapaDeMs({ pontos, destacado }: Props) {
  const [tiles, setTiles] = useState<EstadoDosTiles>(() => ({
    ...TILES_NO_COMECO,
    isOnline: typeof navigator === "undefined" || navigator.onLine !== false,
  }));

  const onTileCarregado = useCallback(
    () => setTiles((atual) => (atual.tilesCarregados > 0 ? atual : { ...atual, tilesCarregados: 1 })),
    []
  );

  const onTileComErro = useCallback(
    () =>
      setTiles((atual) =>
        atual.errosDeTile >= ERROS_ATE_A_RESERVA ? atual : { ...atual, errosDeTile: atual.errosDeTile + 1 }
      ),
    []
  );

  useEffect(() => {
    const ligou = () => setTiles({ ...TILES_NO_COMECO, isOnline: true });
    const caiu = () => setTiles((atual) => ({ ...atual, isOnline: false }));
    window.addEventListener("online", ligou);
    window.addEventListener("offline", caiu);
    return () => {
      window.removeEventListener("online", ligou);
      window.removeEventListener("offline", caiu);
    };
  }, []);

  // A network that swallows the request silently does not fire `tileerror`: without this
  // clock, the TV would stay forever on an empty rectangle waiting for the map.
  useEffect(() => {
    const relogio = setTimeout(
      () => setTiles((atual) => (atual.tilesCarregados > 0 ? atual : { ...atual, errosDeTile: ERROS_ATE_A_RESERVA })),
      ESPERA_PELOS_TILES_MS
    );
    return () => clearTimeout(relogio);
  }, []);

  if (readFonteDoMapa(tiles) === "reserva") return <MapaDeReserva pontos={pontos} destacado={destacado} />;
  return (
    <MapaComTerreno
      pontos={pontos}
      destacado={destacado}
      onTileCarregado={onTileCarregado}
      onTileComErro={onTileComErro}
    />
  );
}
