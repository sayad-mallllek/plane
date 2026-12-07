/**
 * `chat.ver_avaliacao` is created for whoever already saw the customer rating.
 *
 * Since the chat fine-grained actions (W38), the rating and comment of the
 * satisfaction survey went out to whoever had `chat.configurar`. The new action
 * separates the two; migration `20261009140000_ver_avaliacao_do_chat` gives the
 * new action to every role and every per-person grant that had
 * `chat.configurar`, and denies it to whoever had `chat.configurar` denied. That
 * way nobody gains or loses the rating on deploy: the admin decides later, on
 * the Roles screen.
 */
import { beforeAll, describe, expect, it } from "bun:test";
import { readFileSync } from "fs";
import path from "path";
import prisma from "@db";
import { BASELINE_KNOWN_ACTIONS } from "@utils/permissions";
import { cleanDb } from "@tests/helpers/setup";
import { apiClient, createApiToken, createMemberWithToken, createUser, createWorkspace } from "@tests/helpers/factory";

const MIGRACAO = path.resolve(
  import.meta.dir,
  "../../prisma/migrations/20261009140000_ver_avaliacao_do_chat/migration.sql"
);
const VER_AVALIACAO = "chat.ver_avaliacao";

/** The file's statements, one at a time (the driver does not accept several at once). */
const runMigracao = async () => {
  const comandos = readFileSync(MIGRACAO, "utf8")
    .split("\n")
    .filter((linha) => !linha.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((c) => c.trim())
    .filter(Boolean);
  for (const comando of comandos) await prisma.$executeRawUnsafe(comando);
};

describe("migration of the action to view the chat rating", () => {
  let slug: string;
  let wsId: string;
  let admin: ReturnType<typeof apiClient>;
  const funcao: Record<string, string> = {};
  const pessoa: Record<string, { id: string; token: string }> = {};

  const createFuncao = async (key: string, level: number, permissions: string[]) => {
    const r = await prisma.workflowRole.create({
      data: {
        workspaceId: wsId,
        key,
        name: key,
        level,
        isSystem: false,
        permissions,
        knownActions: [...BASELINE_KNOWN_ACTIONS],
      },
    });
    funcao[key] = r.id;
  };

  const createPessoa = async (apelido: string, workflowRoleId: string, granted: string[], revoked: string[]) => {
    const m = await createMemberWithToken(wsId, 7);
    await prisma.workspaceMember.updateMany({
      where: { workspaceId: wsId, memberId: m.user.id },
      data: { workflowRoleId, grantedActions: granted, revokedActions: revoked },
    });
    pessoa[apelido] = { id: m.user.id, token: m.token };
  };

  const readFuncoes = async () => {
    const res = await admin.get(`/workspaces/${slug}/roles/`);
    expect(res.status).toBe(200);
    return Object.fromEntries(((await res.json()) as any[]).map((f) => [f.key, f.permissions as string[]]));
  };

  const readOverrides = (apelido: string) =>
    prisma.workspaceMember.findFirstOrThrow({
      where: { workspaceId: wsId, memberId: pessoa[apelido]!.id },
      select: { grantedActions: true, revokedActions: true },
    });

  const readMinhasAcoes = async (apelido: string) => {
    const res = await apiClient(pessoa[apelido]!.token).get(`/workspaces/${slug}/roles/me/`);
    expect(res.status).toBe(200);
    return ((await res.json()) as any).permissions as string[];
  };

  beforeAll(async () => {
    await cleanDb();
    const dono = await createUser();
    const ws = await createWorkspace(dono.id);
    slug = ws.slug;
    wsId = ws.id;
    admin = apiClient((await createApiToken(dono.id)).token);

    await createFuncao("configura", 9, ["chat.atender", "chat.configurar"]);
    await createFuncao("so-atende", 11, ["chat.atender", "chat.relatorios"]);

    await createPessoa("concedida", funcao["so-atende"]!, ["chat.configurar"], []);
    await createPessoa("negada", funcao["configura"]!, [], ["chat.configurar"]);
    await createPessoa("comum", funcao["so-atende"]!, [], []);

    await runMigracao();
  });

  it("the role that configured the chat now sees the rating", async () => {
    expect((await readFuncoes())["configura"]).toContain(VER_AVALIACAO);
  });

  it("the role that only serves and sees reports still has no rating", async () => {
    expect((await readFuncoes())["so-atende"]).not.toContain(VER_AVALIACAO);
  });

  it("per-person exceptions follow those of chat.configurar", async () => {
    expect((await readOverrides("concedida")).grantedActions as string[]).toContain(VER_AVALIACAO);
    expect((await readOverrides("negada")).revokedActions as string[]).toContain(VER_AVALIACAO);
    const comum = await readOverrides("comum");
    expect(comum.grantedActions as string[]).not.toContain(VER_AVALIACAO);
    expect(comum.revokedActions as string[]).not.toContain(VER_AVALIACAO);
  });

  it("the effective action is the same as for whoever saw the rating before", async () => {
    expect(await readMinhasAcoes("concedida")).toContain(VER_AVALIACAO);
    expect(await readMinhasAcoes("negada")).not.toContain(VER_AVALIACAO);
    expect(await readMinhasAcoes("comum")).not.toContain(VER_AVALIACAO);
  });

  it("running it again changes nothing", async () => {
    const antes = await readFuncoes();
    const overridesAntes = await readOverrides("concedida");
    await runMigracao();
    expect(await readFuncoes()).toEqual(antes);
    expect(await readOverrides("concedida")).toEqual(overridesAntes);
  });
});
