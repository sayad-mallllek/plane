/**
 * Database attached in the text, without a database table: the backup number (the `envio` of the
 * backup plugin) and the marker the block leaves in the ticket or comment HTML
 * (`<banco-anexo data-envio="…">`, see packages/editor).
 */
import { createFieldError } from "@utils/field-error";

/** The plugin that stores the clients' backups. */
export const SLUG_DO_PLUGIN_DE_BACKUPS = "backup-manager";

/**
 * Plane requests the link on behalf of whoever views the ticket (decision of 11/19/2026):
 * the permission comes along, because the person does not need to have the plugin's own.
 */
export const PERMISSOES_DO_DOWNLOAD = ["backup-manager.view", "backup-manager.download"];

export const MENSAGEM_NAO_ANEXADO = "This database is not attached to this system.";
export const MENSAGEM_SEM_PLUGIN = "The backup manager is not active. Notify the administrator.";

/** The levels of the database picker search, in server folder order: month › system › entity › files. */
export const NIVEIS_DA_BUSCA: Record<string, { caminho: string; parametros: readonly string[] }> = {
  meses: { caminho: "/v1/bancos/meses", parametros: [] },
  sistemas: { caminho: "/v1/bancos/sistemas", parametros: ["mes"] },
  entidades: { caminho: "/v1/bancos/entidades", parametros: ["system_id", "mes"] },
  arquivos: { caminho: "/v1/bancos", parametros: ["entity_code", "system_id", "mes", "search", "page", "limit"] },
};

/** Only the parameters the level knows are passed on to the plugin. */
export const pickParametros = (nivel: { parametros: readonly string[] }, query: Record<string, unknown>) =>
  Object.fromEntries(nivel.parametros.filter((p) => query[p] != null && query[p] !== "").map((p) => [p, query[p]]));

/**
 * Only recent databases (request of 11/19/2026): the current and previous month, in the
 * same year. In January, only January. Nobody needs to attach the whole history.
 */
const FUSO = process.env.TZ_PADRAO ?? "America/Campo_Grande";

const readAnoMes = (data: Date): { ano: number; mes: number } => {
  const [ano, mes] = new Intl.DateTimeFormat("en-CA", { timeZone: FUSO, year: "numeric", month: "2-digit" })
    .format(data)
    .split("-")
    .map(Number);
  return { ano, mes };
};

const formatAnoMes = (ano: number, mes: number) => `${ano}-${String(mes).padStart(2, "0")}`;

export const readMesesPermitidos = (hoje: Date): string[] => {
  const { ano, mes } = readAnoMes(hoje);
  return mes > 1 ? [formatAnoMes(ano, mes), formatAnoMes(ano, mes - 1)] : [formatAnoMes(ano, mes)];
};

export const isMesPermitido = (mes: string, hoje: Date): boolean => readMesesPermitidos(hoje).includes(mes);

export const MENSAGEM_MES_ANTIGO = "You can only attach databases from this month and the previous one.";

export const filterMesesRecentes = <T extends { mes?: unknown }>(corpo: { data?: T[] }, hoje: Date) => ({
  ...corpo,
  data: (corpo.data ?? []).filter((linha) => isMesPermitido(String(linha.mes), hoje)),
});

type CorpoDasEntidades = { data?: Array<{ entity_code?: string | number | null } & Record<string, unknown>> };

/** The plugin only knows the service desk code; the name the screen shows comes from Plane's record. */
export const addNomesDasEntidades = (corpo: CorpoDasEntidades, nomes: Map<string, string>): CorpoDasEntidades => ({
  ...corpo,
  data: (corpo.data ?? []).map((linha) => ({ ...linha, entity_name: nomes.get(String(linha.entity_code)) ?? null })),
});

export const readEnvio = (valor: string): string => {
  if (/^\d{1,12}$/.test(valor)) return valor;
  throw createFieldError("envio", "Invalid database.");
};

/** The HTML fragment that proves the database was attached. */
export const buildMarcaDoEnvio = (envio: string): string => `data-envio="${envio}"`;
