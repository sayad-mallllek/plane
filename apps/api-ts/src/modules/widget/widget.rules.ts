/**
 * Pure rules for a widget's scope. `owner_user_id` null = global (appears
 * for everyone); set = widget of the person who uploaded it (only on their home).
 */

/** Widget listings: the home one (globals + mine), the two admin tabs and the person's own. */
export const EscopoDaListagem = { HOME: "home", GLOBAL: "global", USERS: "users", MINE: "mine" } as const;
export type EscopoDaListagem = (typeof EscopoDaListagem)[keyof typeof EscopoDaListagem];

/** Package uploads per minute per person, global and "mine" combined. */
export const ENVIOS_POR_MINUTO = 5;

type TWhereDoDono = Record<string, unknown>;

const WHERE_DO_ESCOPO: Record<EscopoDaListagem, (userId: string) => TWhereDoDono> = {
  home: (userId) => ({ OR: [{ ownerUserId: null }, { ownerUserId: userId }] }),
  global: () => ({ ownerUserId: null }),
  users: () => ({ ownerUserId: { not: null } }),
  mine: (userId) => ({ ownerUserId: userId }),
};

const ESCOPOS_PELA_QUERY = new Set<string>([EscopoDaListagem.GLOBAL, EscopoDaListagem.USERS]);

/** `?scope=` of the listing: `global`, `users` or, with no known value, the home one. */
export function readEscopoDaListagem(valor: unknown): EscopoDaListagem {
  if (typeof valor !== "string" || !ESCOPOS_PELA_QUERY.has(valor)) return EscopoDaListagem.HOME;
  return valor as EscopoDaListagem;
}

export const buildWhereDoEscopo = (escopo: EscopoDaListagem, userId: string): TWhereDoDono =>
  WHERE_DO_ESCOPO[escopo](userId);

/** The "From users" tab shows everyone's private widgets: administrators only. */
export const isEscopoSoDeAdmin = (escopo: EscopoDaListagem): boolean => escopo === EscopoDaListagem.USERS;

/** Global belongs to everyone; private, to whoever uploaded it and to administrators. */
export function isWidgetVisivel(widget: { ownerUserId: string | null }, userId: string, podeAdministrar: boolean) {
  if (widget.ownerUserId === null) return true;
  return widget.ownerUserId === userId || podeAdministrar;
}

const toSlug = (nome: string) => nome.toLowerCase().replace(/\s+/g, "-");

/**
 * Where the bundle lives in storage. A user's goes to that person's folder: two
 * people can upload the same name and version without one overwriting the other.
 */
export function buildStorageKey(
  manifest: { name: string; version: string },
  entryFilename: string,
  ownerUserId: string | null
): string {
  const caminho = `${toSlug(manifest.name)}/${manifest.version}/${entryFilename}`;
  if (ownerUserId === null) return caminho;
  return `usuarios/${ownerUserId}/${caminho}`;
}

type TDono = { id: string; displayName: string; email: string; firstName?: string; lastName?: string };

const serializeDono = (dono: TDono | null | undefined) =>
  dono
    ? {
        id: dono.id,
        display_name: dono.displayName,
        email: dono.email,
        first_name: dono.firstName ?? "",
        last_name: dono.lastName ?? "",
      }
    : null;

/** Snake_case contract of the widget, with the scope and the owner (when it belongs to a user). */
export function serializeWidget(w: any) {
  const ownerUserId: string | null = w.ownerUserId ?? null;
  return {
    id: w.id,
    name: w.name,
    description: w.description ?? null,
    version: w.version,
    author: w.author,
    entry_file: w.entryFile,
    manifest: w.manifest,
    permissions: w.permissions,
    status: w.status,
    storage_key: w.storageKey,
    created_by: w.createdById ?? null,
    scope: ownerUserId === null ? "global" : "user",
    owner_user_id: ownerUserId,
    owner: serializeDono(w.ownerUser),
    created_at: w.createdAt?.toISOString(),
    updated_at: w.updatedAt?.toISOString(),
  };
}
