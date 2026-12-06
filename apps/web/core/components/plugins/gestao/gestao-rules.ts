/**
 * Pure rules for the Settings > Plugins screen: the role × permission grid and
 * the reading of the validation errors the API returns.
 *
 * Outside React on purpose — it is the part that needs a fast test, and the one that
 * guarantees the server error goes back to the FIELD, not just to the toast.
 */

export type TGradeDeGrants = Record<string, string[]>;

export const isMarcadoNaGrade = (grade: TGradeDeGrants, roleId: string, permission: string): boolean =>
  (grade[roleId] ?? []).includes(permission);

/** Checks or unchecks a cell. A role with no permission is dropped from the grid. */
export function toggleNaGrade(grade: TGradeDeGrants, roleId: string, permission: string): TGradeDeGrants {
  const atuais = grade[roleId] ?? [];
  const proximas = atuais.includes(permission) ? atuais.filter((p) => p !== permission) : [...atuais, permission];
  const { [roleId]: _removida, ...resto } = grade;
  return proximas.length ? { ...resto, [roleId]: proximas } : resto;
}

export const contarPermissoesDaFuncao = (grade: TGradeDeGrants, roleId: string): number => (grade[roleId] ?? []).length;

const MENSAGEM_GENERICA = "Could not complete. Try again.";

type TCorpoDeErro = { errors?: unknown; detail?: unknown };

const readCorpo = (erro: unknown): TCorpoDeErro => {
  if (!erro || typeof erro !== "object") return {};
  const comResposta = erro as { response?: { data?: unknown } };
  const data = comResposta.response?.data;
  if (data && typeof data === "object") return data as TCorpoDeErro;
  return erro as TCorpoDeErro;
};

/**
 * `{path, message}` from the API becomes a path → message map, ready to paste into the
 * field. What has no path stays under the empty key (the form's notice).
 */
export function readErrosDeCampo(erro: unknown): Record<string, string> {
  const corpo = readCorpo(erro);
  const lista = Array.isArray(corpo.errors) ? corpo.errors : [];
  const porCampo: Record<string, string> = {};
  for (const item of lista) {
    if (!item || typeof item !== "object") continue;
    const { path, message } = item as { path?: unknown; message?: unknown };
    if (typeof path !== "string" || typeof message !== "string") continue;
    porCampo[path] ??= message;
  }
  if (Object.keys(porCampo).length) return porCampo;
  return { "": typeof corpo.detail === "string" ? corpo.detail : MENSAGEM_GENERICA };
}
