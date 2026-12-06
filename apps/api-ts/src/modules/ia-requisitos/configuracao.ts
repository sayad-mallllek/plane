/**
 * Requirements AI configuration **per workspace**.
 *
 * Not to be confused with `config.ts`: that is where the address, format and credential
 * of the provider live — process-level things the browser never sees. Here lives what
 * each workspace decides about the feature: whether the ghost text appears,
 * whether the analysis runs on save, whether it also runs on comments, and what the
 * screen does with the score.
 *
 * Lives in `WorkspaceSetting` (an existing key/value table), key
 * `ia_requisitos`. **No migration** — the model already fits.
 *
 * This file is PURE on purpose: no Prisma. The route (`index.ts`) reads and writes,
 * and the seeder imports the defaults from here without opening a second
 * database connection — the same arrangement as `utils/permissions.ts`.
 */

export const CHAVE_CONFIG_IA = "ia_requisitos";

/**
 * What the screen does with the score:
 *  - `avisar` — shows the analysis and lets the user save anyway. It is the default.
 *  - `exigir` — below `minimo_aceitacao` saving is blocked, with what
 *    is missing shown on screen. It exists because the owner asked; it must never be the default for whoever
 *    installs Avião. Even here, **no score means no blocking**: the AI being down must not
 *    stop anyone from working.
 *  - `silencioso` — analyzes and stores, without interrupting.
 */
export type ModoDeAnalise = "avisar" | "exigir" | "silencioso";

export type ConfigIaDoEspaco = {
  fantasma_ativo: boolean;
  analise_ativa: boolean;
  analise_em_comentarios: boolean;
  modo: ModoDeAnalise;
  minimo_aceitacao: number;
  mostrar_indicador: boolean;
  /**
   * The "Improve with AI" button can fall back to the requirements AI when the workspace has no
   * provider of its own configured (`AiProvider`). Turning it off here returns the
   * button to the old behavior: without its own provider, it says there is no
   * provider. The settings screen does not have this switch yet — it exists
   * for whoever needs to turn off text output through the API.
   */
  melhoria_ativa: boolean;
};

/** The contract defaults, applying to every workspace that never adjusted anything. */
export const CONFIG_IA_PADRAO: ConfigIaDoEspaco = {
  fantasma_ativo: true,
  analise_ativa: true,
  analise_em_comentarios: true,
  modo: "avisar",
  minimo_aceitacao: 70,
  mostrar_indicador: true,
  melhoria_ativa: true,
};

const MODOS: ModoDeAnalise[] = ["avisar", "exigir", "silencioso"];

function booleano(valor: unknown, padrao: boolean): boolean {
  return typeof valor === "boolean" ? valor : padrao;
}

function modo(valor: unknown, padrao: ModoDeAnalise): ModoDeAnalise {
  return MODOS.find((m) => m === valor) ?? padrao;
}

/**
 * The type is checked before conversion: `Number(null)`, `Number("")` and
 * `Number([])` are 0, and sending `null` in the PATCH would become "minimum zero" instead of
 * "I did not touch this".
 */
function percentual(valor: unknown, padrao: number): number {
  if (typeof valor !== "number" && typeof valor !== "string") return padrao;
  if (valor === "") return padrao;
  const n = Number(valor);
  if (!Number.isFinite(n)) return padrao;
  return Math.min(Math.max(Math.round(n), 0), 100);
}

/**
 * What is stored, read as an object.
 *
 * The column is `Json`, but nothing guarantees the content is our object: it may
 * have been stored as text, as a list, as `null`, or by an earlier version
 * with another shape. **None of this may bring the route down** — whatever cannot
 * be used becomes `{}` and falls back to the defaults.
 */
function comoObjeto(valor: unknown): Record<string, unknown> {
  const bruto = typeof valor === "string" ? tentarLerJson(valor) : valor;
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return {};
  return bruto as Record<string, unknown>;
}

function tentarLerJson(texto: string): unknown {
  try {
    return JSON.parse(texto);
  } catch {
    console.warn("[ia-requisitos] workspace configuration unreadable; using the defaults.");
    return null;
  }
}

/** Applies the defaults field by field: a missing or wrong-typed key does not contaminate the rest. */
export function sanitizarConfigIa(valor: unknown): ConfigIaDoEspaco {
  const g = comoObjeto(valor);
  return {
    fantasma_ativo: booleano(g.fantasma_ativo, CONFIG_IA_PADRAO.fantasma_ativo),
    analise_ativa: booleano(g.analise_ativa, CONFIG_IA_PADRAO.analise_ativa),
    analise_em_comentarios: booleano(g.analise_em_comentarios, CONFIG_IA_PADRAO.analise_em_comentarios),
    modo: modo(g.modo, CONFIG_IA_PADRAO.modo),
    minimo_aceitacao: percentual(g.minimo_aceitacao, CONFIG_IA_PADRAO.minimo_aceitacao),
    mostrar_indicador: booleano(g.mostrar_indicador, CONFIG_IA_PADRAO.mostrar_indicador),
    melhoria_ativa: booleano(g.melhoria_ativa, CONFIG_IA_PADRAO.melhoria_ativa),
  };
}

/**
 * Partial write: whatever the body does not bring stays as it is. This way the screen
 * can send only the switch the person touched, without resending the rest.
 */
export function mesclarConfigIa(gravado: unknown, corpo: unknown): ConfigIaDoEspaco {
  const atual = sanitizarConfigIa(gravado);
  const b = comoObjeto(corpo);
  return {
    fantasma_ativo: booleano(b.fantasma_ativo, atual.fantasma_ativo),
    analise_ativa: booleano(b.analise_ativa, atual.analise_ativa),
    analise_em_comentarios: booleano(b.analise_em_comentarios, atual.analise_em_comentarios),
    modo: modo(b.modo, atual.modo),
    minimo_aceitacao: percentual(b.minimo_aceitacao, atual.minimo_aceitacao),
    mostrar_indicador: booleano(b.mostrar_indicador, atual.mostrar_indicador),
    melhoria_ativa: booleano(b.melhoria_ativa, atual.melhoria_ativa),
  };
}
