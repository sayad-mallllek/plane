/**
 * What to do with the upload of a plugin whose slug may already exist.
 *
 * `Plugin.slug` is unique across the whole table, including rows with `deletedAt`.
 * Instead of creating a second row, the upload reuses the record: it updates
 * (higher version) or reactivates (after deletion). Reactivating keeps the same id, and
 * with it the configuration and the permissions granted to the plugin.
 */
export const PLUGIN_UPLOAD_ACAO = {
  CREATE: "create",
  UPGRADE: "upgrade",
  REINSTALL: "reinstall",
} as const;

export type PluginUploadAcao = (typeof PLUGIN_UPLOAD_ACAO)[keyof typeof PLUGIN_UPLOAD_ACAO];

export interface IPluginCadastrado {
  version: string;
  deletedAt: Date | null;
}

export class PluginVersionRejectedError extends Error {
  readonly status = 409;

  constructor(slug: string, versaoAtual: string, versaoEnviada: string) {
    super(
      `Plugin "${slug}" is already at version ${versaoAtual}. Upload a version higher than ${versaoAtual} (received: ${versaoEnviada}).`
    );
    this.name = new.target.name;
  }
}

const parseSemver = (version: string): number[] => version.split(".").map(Number);

/** Negative if `a < b`, zero if equal, positive if `a > b`. Number by number: 1.10.0 > 1.9.0. */
export const compareSemver = (a: string, b: string): number => {
  const [partesA, partesB] = [parseSemver(a), parseSemver(b)];
  const diferenca = partesA.map((parte, i) => parte - (partesB[i] ?? 0)).find((d) => d !== 0);
  return diferenca ?? 0;
};

export const resolvePluginUploadAcao = (
  cadastrado: IPluginCadastrado | null,
  version: string,
  slug = ""
): PluginUploadAcao => {
  if (!cadastrado) return PLUGIN_UPLOAD_ACAO.CREATE;
  if (cadastrado.deletedAt) return PLUGIN_UPLOAD_ACAO.REINSTALL;
  if (compareSemver(version, cadastrado.version) > 0) return PLUGIN_UPLOAD_ACAO.UPGRADE;
  throw new PluginVersionRejectedError(slug, cadastrado.version, version);
};
