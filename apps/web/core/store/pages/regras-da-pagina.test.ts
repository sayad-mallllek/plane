/**
 * Who edits, locks, archives and deletes a system page. Pure: the store
 * resolves the matrix actions and passes the booleans. Run with `bun test core/store/pages`.
 */
import { describe, expect, it } from "bun:test";
import {
  ACAO_DE_ESCREVER_PAGINA,
  ACAO_DE_GERIR_PAGINA_DE_OUTRO,
  isPageContentEditable,
  isPageEditAllowed,
  isPageManageAllowed,
} from "./regras-da-pagina";

describe("matrix actions", () => {
  it("uses the keys that api-ts checks", () => {
    expect(ACAO_DE_ESCREVER_PAGINA).toBe("page.create");
    expect(ACAO_DE_GERIR_PAGINA_DE_OUTRO).toBe("page.manage.all");
  });
});

describe("isPageEditAllowed", () => {
  it("public page: anyone who writes pages in the system can edit, owner or not", () => {
    expect(isPageEditAllowed({ isOwner: false, isPublic: true, canWrite: true })).toBe(true);
    expect(isPageEditAllowed({ isOwner: true, isPublic: true, canWrite: true })).toBe(true);
  });

  it("public page: denies those who do not write pages", () => {
    expect(isPageEditAllowed({ isOwner: false, isPublic: true, canWrite: false })).toBe(false);
    expect(isPageEditAllowed({ isOwner: true, isPublic: true, canWrite: false })).toBe(false);
  });

  it("private page: only the owner edits", () => {
    expect(isPageEditAllowed({ isOwner: true, isPublic: false, canWrite: false })).toBe(true);
    expect(isPageEditAllowed({ isOwner: false, isPublic: false, canWrite: true })).toBe(false);
  });
});

describe("isPageManageAllowed", () => {
  it("the owner always locks, archives and deletes their own page", () => {
    expect(isPageManageAllowed({ isOwner: true, canManageAll: false })).toBe(true);
  });

  it("someone else's page only with page.manage.all", () => {
    expect(isPageManageAllowed({ isOwner: false, canManageAll: true })).toBe(true);
    expect(isPageManageAllowed({ isOwner: false, canManageAll: false })).toBe(false);
  });
});

describe("isPageContentEditable", () => {
  const livre = { isArchived: false, isLocked: false, isOwner: false, isPublic: true, canWrite: true };

  it("public and free: anyone who writes pages edits", () => {
    expect(isPageContentEditable(livre)).toBe(true);
    expect(isPageContentEditable({ ...livre, canWrite: false })).toBe(false);
  });

  it("the owner edits the content even without writing pages", () => {
    expect(isPageContentEditable({ ...livre, isOwner: true, isPublic: false, canWrite: false })).toBe(true);
  });

  it("someone else's private page is not editable", () => {
    expect(isPageContentEditable({ ...livre, isPublic: false })).toBe(false);
  });

  it("archived or locked is not editable by anyone", () => {
    expect(isPageContentEditable({ ...livre, isOwner: true, isArchived: true })).toBe(false);
    expect(isPageContentEditable({ ...livre, isOwner: true, isLocked: true })).toBe(false);
  });
});
