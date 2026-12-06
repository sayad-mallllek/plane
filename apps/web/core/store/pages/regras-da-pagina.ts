/**
 * Who edits, locks, archives and deletes a system page, per the action
 * matrix (no role levels). The store resolves the actions and passes booleans.
 */

/**
 * Writing pages in the system. api-ts only requires taking part in the system to
 * edit a public page; the matrix uses `page.create`, which has the same pattern
 * (Member and Manager) as the old `>= MEMBER` cutoff.
 */
export const ACAO_DE_ESCREVER_PAGINA = "page.create";

/** Lock, archive, move, change access and delete another person's page (`canManage` of api-ts). */
export const ACAO_DE_GERIR_PAGINA_DE_OUTRO = "page.manage.all";

type TEdicao = { isOwner: boolean; isPublic: boolean; canWrite: boolean };

/** Public: whoever writes pages in the system edits. Private: only the owner. */
export const isPageEditAllowed = ({ isOwner, isPublic, canWrite }: TEdicao): boolean =>
  (isPublic && canWrite) || (!isPublic && isOwner);

/** The owner always can; another person's page requires `page.manage.all`. */
export const isPageManageAllowed = ({ isOwner, canManageAll }: { isOwner: boolean; canManageAll: boolean }): boolean =>
  isOwner || canManageAll;

type TConteudo = TEdicao & { isArchived: boolean; isLocked: boolean };

/** Archived or locked nobody edits; otherwise, the owner or whoever writes pages (if public). */
export const isPageContentEditable = ({ isArchived, isLocked, isOwner, isPublic, canWrite }: TConteudo): boolean =>
  !isArchived && !isLocked && (isOwner || (isPublic && canWrite));
