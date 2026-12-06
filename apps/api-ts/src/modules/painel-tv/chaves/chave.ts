/**
 * TV panel API key (W18): the credential of the panels that run without login.
 *
 * The TV can only open a URL, so the key travels in the `X-Panel-Key` header and,
 * when it is the panel page that is loading, in `?key=`. The database stores
 * ONLY the SHA-256 hash and the last four characters: the plain key appears
 * a single time, on creation.
 *
 * Everything here is pure, with no database.
 */

import { createHash, randomBytes } from "crypto";

export const PAINEIS_DA_CHAVE = ["ti", "qualidade", "atendimento", "mapa", "backups"] as const;
export type PainelDaChave = (typeof PAINEIS_DA_CHAVE)[number];

const PAINEIS = new Set<string>(PAINEIS_DA_CHAVE);

export const isPainelDaChave = (valor: unknown): valor is PainelDaChave =>
  typeof valor === "string" && PAINEIS.has(valor);

/**
 * Wildcard scope: the GENERAL key opens all panels, including the ones that do not
 * exist yet. It is the screen default: the reception TV usually alternates between the
 * panels, and one key per panel would become four links to paste into the TV.
 */
export const ESCOPO_TODOS = "todos";

const isEscopoConhecido = (valor: unknown): boolean => valor === ESCOPO_TODOS || isPainelDaChave(valor);

export const PREFIXO_DA_CHAVE = "ptv_";
export const CABECALHO_DA_CHAVE = "x-panel-key";

const BYTES_DA_CHAVE = 32;

/** `ptv_` + 32 random bytes in base64url (without `=`), ~47 characters. */
export function generateChave(random: (tamanho: number) => Buffer = randomBytes): string {
  return `${PREFIXO_DA_CHAVE}${random(BYTES_DA_CHAVE).toString("base64url")}`;
}

/** SHA-256 in hexadecimal. Surrounding whitespace does not count: the TV pastes the key from the URL. */
export const hashChave = (valor: string): string => createHash("sha256").update(valor.trim()).digest("hex");

export const readUltimos4 = (valor: string): string => valor.trim().slice(-4);

export const isEscopoLiberado = (escopos: readonly string[], painel: PainelDaChave): boolean =>
  escopos.includes(ESCOPO_TODOS) || escopos.includes(painel);

type Cabecalhos = Record<string, string | undefined> | undefined;
type Consulta = Record<string, unknown> | undefined;

/** The header wins; the URL is the path of whoever just opened the page on the TV. */
export function readChaveDaRequisicao(headers: Cabecalhos, query: Consulta): string | null {
  const doCabecalho = headers?.[CABECALHO_DA_CHAVE];
  if (typeof doCabecalho === "string" && doCabecalho.trim()) return doCabecalho.trim();
  const daUrl = query?.key;
  if (typeof daUrl === "string" && daUrl.trim()) return daUrl.trim();
  return null;
}

export type ErroDeCampo = { path: string; message: string };
export type EscopoDaChave = PainelDaChave | typeof ESCOPO_TODOS;
export type ChaveInput = { name: string; scopes: EscopoDaChave[] };

const readEscopos = (valor: unknown): string[] => {
  if (Array.isArray(valor)) return valor.map((v) => String(v).trim()).filter(Boolean);
  if (typeof valor === "string") {
    return valor
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
  }
  return [];
};

/** Key form: name and panels. Each refusal goes back to the screen field. */
export function parseChaveInput(body: Record<string, unknown>): { data: ChaveInput; erros: ErroDeCampo[] } {
  const erros: ErroDeCampo[] = [];
  const name = String(body.name ?? "").trim();
  if (!name) erros.push({ path: "name", message: "Enter the key name." });

  const escopos = [...new Set(readEscopos(body.scopes))];
  const desconhecido = escopos.find((e) => !isEscopoConhecido(e));
  if (desconhecido) erros.push({ path: "scopes", message: `Unknown panel: ${desconhecido}.` });
  else if (!escopos.length) erros.push({ path: "scopes", message: "Choose at least one panel." });

  // "All panels" swallows the others: storing both would make the screen list
  // say "general + map", as if map were a limit that does not exist.
  const finais = escopos.includes(ESCOPO_TODOS) ? [ESCOPO_TODOS] : escopos;
  return { data: { name: name.slice(0, 120), scopes: finais as EscopoDaChave[] }, erros };
}

/**
 * Title of each panel, for whoever only needs to cite it (e.g. the "Useful links"
 * cards). The panel itself draws its own header; here it is just the name.
 */
export const TITULO_DO_PAINEL: Record<PainelDaChave, string> = {
  ti: "IT Panel",
  qualidade: "Quality Panel",
  atendimento: "Service Panel",
  mapa: "Ticket Map",
  backups: "Backups Panel",
};
