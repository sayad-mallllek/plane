/**
 * Role × permission grid of the plugin: reading, validation and what to change.
 *
 * Pure on purpose (no Prisma here): the rule of who can receive what is
 * the part that needs a fast test, and the write becomes a diff, not a
 * delete-everything-and-write; repeating the same grid must not rewrite any row.
 *
 * The stored `subject_id` is the role LEVEL, because it is what the person's
 * membership carries (`workspace_members.role`) and it is by that that the gateway resolves
 * permissions at runtime.
 */

export type TFuncaoDoEspaco = { id: string; key: string; name: string; level: number };
export type TPermissaoDeclarada = { key: string; label: string; description?: string };
export type TErroDeCampo = { path: string; message: string };

export type TGradeDeGrants = Record<string, string[]>;

export type TLinhaDeGrant = { subjectId: string; permission: string };

const asStringList = (raw: unknown): string[] =>
  Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string") : [];

const pathDaFuncao = (roleId: string) => `grants.${roleId}`;

/**
 * Reads the PUT body. A validation error comes back with the field path (the row of the
 * role in the grid), never a loose text.
 */
export function parseGradeDeGrants(
  raw: unknown,
  funcoes: readonly TFuncaoDoEspaco[],
  permissoes: readonly TPermissaoDeclarada[]
): { grade: TGradeDeGrants; errors: TErroDeCampo[] } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { grade: {}, errors: [{ path: "grants", message: "Send the permission grid by role." }] };
  }

  const porId = new Map(funcoes.map((f) => [f.id, f]));
  const declaradas = new Set(permissoes.map((p) => p.key));
  const errors: TErroDeCampo[] = [];
  const grade: TGradeDeGrants = {};

  for (const [roleId, valor] of Object.entries(raw as Record<string, unknown>)) {
    if (!porId.has(roleId)) {
      errors.push({ path: pathDaFuncao(roleId), message: "Role not found in this workspace." });
      continue;
    }
    if (!Array.isArray(valor)) {
      errors.push({ path: pathDaFuncao(roleId), message: "Select the permissions for this role." });
      continue;
    }
    const chaves = [...new Set(asStringList(valor))];
    const desconhecida = chaves.find((c) => !declaradas.has(c));
    if (desconhecida) {
      errors.push({ path: pathDaFuncao(roleId), message: `Unknown permission: ${desconhecida}.` });
      continue;
    }
    if (chaves.length) grade[roleId] = chaves;
  }

  return { grade: errors.length ? {} : grade, errors };
}

/**
 * Screen grid (by role id) built from the stored rows (by level).
 * A permission row that the current manifest no longer declares (left over from an
 * earlier plugin version) is left out: the screen does not show it, and the next
 * save deletes it through the diff.
 */
export function buildGradeDasLinhas(
  linhas: readonly TLinhaDeGrant[],
  funcoes: readonly TFuncaoDoEspaco[],
  permissoes?: readonly TPermissaoDeclarada[]
): TGradeDeGrants {
  const idPorNivel = new Map(funcoes.map((f) => [String(f.level), f.id]));
  const declaradas = permissoes ? new Set(permissoes.map((p) => p.key)) : null;
  const grade: TGradeDeGrants = {};
  for (const linha of linhas) {
    const roleId = idPorNivel.get(linha.subjectId);
    if (!roleId) continue;
    if (declaradas && !declaradas.has(linha.permission)) continue;
    (grade[roleId] ??= []).push(linha.permission);
  }
  for (const chaves of Object.values(grade)) chaves.sort();
  return grade;
}

const chaveDaLinha = (linha: TLinhaDeGrant) => `${linha.subjectId}\u0000${linha.permission}`;

/** Rows the requested grid represents, in the stored format. */
export function buildLinhasDaGrade(grade: TGradeDeGrants, funcoes: readonly TFuncaoDoEspaco[]): TLinhaDeGrant[] {
  const nivelPorId = new Map(funcoes.map((f) => [f.id, String(f.level)]));
  return Object.entries(grade).flatMap(([roleId, permissoes]) => {
    const subjectId = nivelPorId.get(roleId);
    if (!subjectId) return [];
    return permissoes.map((permission) => ({ subjectId, permission }));
  });
}

/** What to write and what to delete to reach the requested grid. Repeating gives empty. */
export function diffLinhasDeGrant(
  atuais: readonly TLinhaDeGrant[],
  desejadas: readonly TLinhaDeGrant[]
): { toAdd: TLinhaDeGrant[]; toRemove: TLinhaDeGrant[] } {
  const chavesAtuais = new Set(atuais.map(chaveDaLinha));
  const chavesDesejadas = new Set(desejadas.map(chaveDaLinha));
  return {
    toAdd: desejadas.filter((linha) => !chavesAtuais.has(chaveDaLinha(linha))),
    toRemove: atuais.filter((linha) => !chavesDesejadas.has(chaveDaLinha(linha))),
  };
}
