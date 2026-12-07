/**
 * Ombudsman: validation of what the bot sends, screen filters, and the service
 * (CNPJ that identifies the entity, marking as read recording who and when,
 * unread counter). DAO mocked; no database.
 */
import { describe, expect, it, mock } from "bun:test";
import { buildOuvidoriaWhere, validateOuvidoriaInput } from "@modules/ouvidoria/ouvidoria.rules";
import { createOuvidoriaService, type OuvidoriaDeps } from "@modules/ouvidoria/ouvidoria.service";
import { FieldValidationError, NotFoundError } from "@utils/erro-de-dominio";

const WS = "11111111-1111-4111-8111-111111111111";
const AGORA = new Date("2026-09-22T15:00:00.000Z");

const valido = {
  kind: "reclamacao",
  cnpj: "12.345.678/0001-90",
  name: "Maria",
  message: "O sistema caiu.",
  phone: "5567999990000",
};

describe("validateOuvidoriaInput", () => {
  it("accepts the bot's record and leaves the CNPJ with digits only", () => {
    const { data, errors } = validateOuvidoriaInput(valido);
    expect(errors).toEqual([]);
    expect(data).toMatchObject({
      kind: "reclamacao",
      cnpj: "12345678000190",
      name: "Maria",
      message: "O sistema caiu.",
    });
  });

  it("rejects a type outside the catalog, a CNPJ without 14 digits, empty name and message", () => {
    const { errors } = validateOuvidoriaInput({ kind: "elogio", cnpj: "123", name: " ", message: "" });
    expect(errors.map((e) => e.path).sort()).toEqual(["cnpj", "kind", "message", "name"]);
    expect(errors.find((e) => e.path === "cnpj")?.message).toBe("Enter the CNPJ with 14 digits.");
  });

  it("no message carries a dash", () => {
    const { errors } = validateOuvidoriaInput({});
    for (const e of errors) expect(e.message).not.toContain("—");
  });
});

describe("buildOuvidoriaWhere", () => {
  it("no filter: the whole workspace", () => {
    expect(buildOuvidoriaWhere(WS, {})).toEqual({ workspaceId: WS });
  });

  it("filters by type and by read", () => {
    expect(buildOuvidoriaWhere(WS, { kind: "sugestao", read: "false" })).toEqual({
      workspaceId: WS,
      kind: "sugestao",
      readAt: null,
    });
    expect(buildOuvidoriaWhere(WS, { read: "true" })).toEqual({ workspaceId: WS, readAt: { not: null } });
  });

  it("ignores an unknown type", () => {
    expect(buildOuvidoriaWhere(WS, { kind: "x" })).toEqual({ workspaceId: WS });
  });
});

const linha = (over: Record<string, unknown> = {}) => ({
  id: "o1",
  createdAt: AGORA,
  workspaceId: WS,
  kind: "reclamacao",
  entityId: "e1",
  cnpj: "12345678000190",
  name: "Maria",
  phone: null,
  message: "x",
  chatSessionId: null,
  protocol: null,
  readAt: null,
  readById: null,
  ...over,
});

const makeService = (over: Record<string, unknown> = {}) => {
  const dao = {
    findEntidadePorCnpj: mock(async () => ({ id: "e1", name: "Prefeitura" })),
    create: mock(async (data: any) => linha(data)),
    findMany: mock(async () => [linha()]),
    count: mock(async () => 1),
    findOne: mock(async () => linha()),
    markRead: mock(async (_id: string, data: any) => linha(data)),
    findEntidades: mock(async () => [{ id: "e1", name: "Prefeitura" }]),
    findUsuarios: mock(async () => [{ id: "u1", displayName: "Ana" }]),
    findSolicitacoes: mock(async () => []),
    linkSolicitacao: mock(async () => ({})),
    ...over,
  } as unknown as OuvidoriaDeps["dao"];
  const publish = mock(() => undefined);
  const service = createOuvidoriaService({ dao, publish, now: () => AGORA });
  return { service, dao, publish };
};

describe("OuvidoriaService.create", () => {
  it("resolves the entity by CNPJ, stores it and notifies the screen", async () => {
    const { service, dao, publish } = makeService();
    const dto = await service.create(WS, valido);
    expect((dao.create as any).mock.calls[0][0]).toMatchObject({
      workspaceId: WS,
      entityId: "e1",
      cnpj: "12345678000190",
    });
    expect(dto).toMatchObject({
      kind: "reclamacao",
      kind_label: "Complaint",
      entity: { id: "e1", name: "Prefeitura" },
    });
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it("a CNPJ that is not of a workspace entity comes back in the cnpj field", async () => {
    const { service, dao } = makeService({ findEntidadePorCnpj: mock(async () => null) });
    const erro = await service.create(WS, valido).catch((e) => e);
    expect(erro).toBeInstanceOf(FieldValidationError);
    expect(erro.errors).toEqual([
      { path: "cnpj", message: "CNPJ not found. Check the numbers and send again." },
    ]);
    expect(dao.create).not.toHaveBeenCalled();
  });
});

describe("OuvidoriaService.markRead", () => {
  it("records who read it and when", async () => {
    const { service, dao } = makeService();
    const dto = await service.markRead({ workspaceId: WS, userId: "u1" }, "o1");
    expect((dao.markRead as any).mock.calls[0]).toEqual(["o1", { readAt: AGORA, readById: "u1" }]);
    expect(dto.read_by).toEqual({ id: "u1", display_name: "Ana" });
  });

  it("already read: keeps the first reader", async () => {
    const { service, dao } = makeService({ findOne: mock(async () => linha({ readAt: AGORA, readById: "u9" })) });
    await service.markRead({ workspaceId: WS, userId: "u1" }, "o1");
    expect(dao.markRead).not.toHaveBeenCalled();
  });

  it("from another workspace: not found", async () => {
    const { service } = makeService({ findOne: mock(async () => null) });
    expect(service.markRead({ workspaceId: WS, userId: "u1" }, "o1")).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("OuvidoriaService.countUnread", () => {
  it("counts only the unread ones of the workspace", async () => {
    const { service, dao } = makeService({ count: mock(async () => 3) });
    expect(await service.countUnread(WS)).toEqual({ count: 3 });
    expect((dao.count as any).mock.calls[0][0]).toEqual({ workspaceId: WS, readAt: null });
  });
});
