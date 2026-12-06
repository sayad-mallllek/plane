/**
 * Technical customer data sent by the system that embeds the widget
 * (version, computer, browser, operating system, resolution and reason).
 * They arrive via query string (`?versao=`, `?info={...}`) or in the body of
 * `POST /sessions/` and are stored in `chat_sessions.client_info`.
 *
 * Only known keys get in: the widget is public, and what it sends is third-party text
 * shown to the agent.
 */

const ALIASES = {
  versao: ["versao", "version", "app_version"],
  computador: ["computador", "computer", "hostname"],
  navegador: ["navegador", "browser"],
  so: ["so", "os"],
  resolucao: ["resolucao", "resolution"],
  motivo: ["motivo", "reason"],
} as const;

export type CampoDoCliente = keyof typeof ALIASES;
export type ClientInfo = Partial<Record<CampoDoCliente, string>>;

const LIMITE_DO_VALOR = 500;

function safeJson(texto: string): unknown {
  try {
    return JSON.parse(texto);
  } catch {
    return null;
  }
}

function readObjeto(raw: unknown): Record<string, unknown> {
  const valor = typeof raw === "string" ? safeJson(raw) : raw;
  return valor && typeof valor === "object" && !Array.isArray(valor) ? (valor as Record<string, unknown>) : {};
}

const readValor = (valor: unknown): string | null => {
  if (valor === null || valor === undefined || typeof valor === "object") return null;
  const texto = String(valor).trim();
  return texto ? texto.slice(0, LIMITE_DO_VALOR) : null;
};

export function parseClientInfo(raw: unknown): ClientInfo {
  const objeto = readObjeto(raw);
  const pares = Object.entries(ALIASES)
    .map(([campo, nomes]) => [campo, nomes.map((n) => readValor(objeto[n])).find(Boolean) ?? null] as const)
    .filter(([, valor]) => valor !== null);
  return Object.fromEntries(pares) as ClientInfo;
}

/** Resumed conversation: what came now completes (and updates) what was already stored. */
export const mergeClientInfo = (atual: unknown, novo: ClientInfo): ClientInfo => ({
  ...parseClientInfo(atual),
  ...novo,
});
