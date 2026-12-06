/**
 * Service of the widget registry: upload (global or "mine"), listings by
 * scope, visibility of the private widget and the move to global. The routes only
 * read the request and call from here. Dependencies injected for tests.
 */
import type { WidgetDao } from "@modules/widget/widget.dao";
import {
  buildStorageKey,
  buildWhereDoEscopo,
  EscopoDaListagem,
  isEscopoSoDeAdmin,
  isWidgetVisivel,
  readEscopoDaListagem,
  serializeWidget,
} from "@modules/widget/widget.rules";
import { paginate } from "@utils/pagination";
import type { MaybeAdminUser } from "@utils/registry-access";
import type { WidgetStorageDriver } from "@utils/widget-storage";
import { extractWidgetZip } from "@utils/widget-zip";
import { validateManifest } from "@utils/widget-manifest";

type TDeps = {
  dao: WidgetDao;
  storage: Pick<WidgetStorageDriver, "put">;
  isUploader: (user: MaybeAdminUser) => Promise<boolean>;
};

type TFiltrosDaListagem = { name?: string; author?: string; status?: string; version?: string; cursor?: string };

const failWith = (status: number, message: string) => Object.assign(new Error(message), { status });

const NAO_ENCONTRADO = "Widget not found.";

/** Optional listing filters: each one only applies when it came in the query. */
const FILTROS: Record<keyof Omit<TFiltrosDaListagem, "cursor">, (valor: string) => Record<string, unknown>> = {
  name: (valor) => ({ name: { contains: valor, mode: "insensitive" } }),
  author: (valor) => ({ author: { contains: valor, mode: "insensitive" } }),
  status: (valor) => ({ status: valor }),
  version: (valor) => ({ version: valor }),
};

const buildWhereDosFiltros = (query: TFiltrosDaListagem): Record<string, unknown> =>
  Object.assign(
    {},
    ...Object.entries(FILTROS)
      .filter(([campo]) => query[campo as keyof TFiltrosDaListagem])
      .map(([campo, build]) => build(query[campo as keyof TFiltrosDaListagem] as string))
  );

export const createWidgetService = ({ dao, storage, isUploader }: TDeps) => {
  /** Instance admin/superuser always; the rest, by the uploader rule (IT, plugin.manage). */
  const canAdministrar = (user: MaybeAdminUser) => isUploader(user);

  const requireAdministrar = async (user: MaybeAdminUser) => {
    if (!(await canAdministrar(user))) throw failWith(403, "Only those who administer widgets can do this.");
  };

  /** The live widget, if the person can see it. Another person's private one answers as nonexistent. */
  const findVisivel = async (id: string, user: MaybeAdminUser) => {
    const widget = await dao.findVivo(id);
    if (!widget) throw failWith(404, NAO_ENCONTRADO);
    const isDeOutraPessoa = widget.ownerUserId !== null && widget.ownerUserId !== user.id;
    const podeAdministrar = isDeOutraPessoa && (await canAdministrar(user));
    if (!isWidgetVisivel(widget, user.id, podeAdministrar)) throw failWith(404, NAO_ENCONTRADO);
    return widget;
  };

  const requireVersaoNova = async (alvo: { name: string; version: string; ownerUserId: string | null }) => {
    if (await dao.findMesmaVersao(alvo)) {
      throw failWith(409, `The widget "${alvo.name}" in version ${alvo.version} already exists.`);
    }
  };

  const list = (where: Record<string, unknown>, cursor?: string) =>
    paginate({
      query: (skip, take) => dao.findPagina(where, skip, take),
      count: () => dao.count(where),
      cursor,
      transform: (items) => items.map(serializeWidget),
    });

  return {
    findVisivel,

    /**
     * Package upload. A null `ownerUserId` publishes for everyone; with an owner, the
     * widget stays only on the person's home. Validation and limits are the same.
     */
    async upload(zip: Buffer, user: MaybeAdminUser, ownerUserId: string | null) {
      const { manifest: rawManifest, entryBuffer, entryFilename } = extractWidgetZip(zip);
      const manifest = validateManifest(rawManifest);
      await requireVersaoNova({ name: manifest.name, version: manifest.version, ownerUserId });

      const storageKey = buildStorageKey(manifest, entryFilename, ownerUserId);
      await storage.put(storageKey, entryBuffer);

      const widget = await dao.createWithVersao({
        name: manifest.name,
        description: manifest.description || null,
        version: manifest.version,
        author: manifest.author,
        entryFile: entryFilename,
        manifest: rawManifest,
        permissions: manifest.permissions,
        storageKey,
        createdById: user.id,
        ownerUserId,
      });
      return serializeWidget(widget);
    },

    /** Only those who take part in some active workspace have their own widgets. */
    async requireMembroAtivo(user: MaybeAdminUser) {
      if (!(await dao.isMembroAtivo(user.id))) {
        throw failWith(403, "To upload a widget, you must be part of an active workspace.");
      }
    },

    /** Listing by `?scope=`: home (global + mine), `global` or `users` (admins only). */
    async listByEscopo(query: TFiltrosDaListagem & { scope?: string }, user: MaybeAdminUser) {
      const escopo = readEscopoDaListagem(query.scope);
      if (isEscopoSoDeAdmin(escopo)) await requireAdministrar(user);
      const where = { deletedAt: null, ...buildWhereDoEscopo(escopo, user.id), ...buildWhereDosFiltros(query) };
      return list(where, query.cursor);
    },

    listMine(user: MaybeAdminUser, cursor?: string) {
      return list({ deletedAt: null, ...buildWhereDoEscopo(EscopoDaListagem.MINE, user.id) }, cursor);
    },

    /** The person removes their own widget. Another person's answers as nonexistent. */
    async removeMine(id: string, user: MaybeAdminUser) {
      const widget = await dao.findVivo(id);
      if (widget?.ownerUserId !== user.id) throw failWith(404, NAO_ENCONTRADO);
      await dao.softDelete(id);
    },

    /** A user widget becomes valid for everyone. The same name and version already global is refused. */
    async makeGlobal(id: string, user: MaybeAdminUser) {
      await requireAdministrar(user);
      const widget = await findVisivel(id, user);
      if (widget.ownerUserId === null) throw failWith(400, "The widget already appears for everyone.");
      await requireVersaoNova({ name: widget.name, version: widget.version, ownerUserId: null });
      return serializeWidget(await dao.setDono(id, null));
    },

    /**
     * Removal via the admin screen. The global one still requires instance
     * admin; a user one can also be removed by those who administer widgets.
     */
    async removeComoAdmin(id: string, user: MaybeAdminUser) {
      const widget = await findVisivel(id, user);
      const isAdminDaInstancia = user.isInstanceAdmin || user.isSuperuser;
      const podeRemover = isAdminDaInstancia || (widget.ownerUserId !== null && (await canAdministrar(user)));
      if (!podeRemover) throw failWith(403, "Only instance administrators can manage widgets.");
      await dao.softDelete(id);
      return widget;
    },
  };
};

export type WidgetService = ReturnType<typeof createWidgetService>;
