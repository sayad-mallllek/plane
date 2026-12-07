/**
 * W44: `issue.export` and `extension.upload` are born with whoever already did
 * this by level.
 *
 * The screen exported at level 15 (Member) and the server accepted extensions
 * at level 12 (IT). Both decisions became catalog actions; the system roles
 * receive them by default at boot, and the migration
 * `20261016120000_acoes_que_a_tela_decidia_por_nivel` gives the action to the
 * roles created in the screen with the same level. Nobody gains or loses on
 * deploy.
 */
import { beforeAll, describe, expect, it } from "bun:test";
import { readFileSync } from "fs";
import path from "path";
import prisma from "@db";
import { BASELINE_KNOWN_ACTIONS } from "@utils/permissions";
import { cleanDb } from "@tests/helpers/setup";
import { createUser, createWorkspace } from "@tests/helpers/factory";

const MIGRACAO = path.resolve(
  import.meta.dir,
  "../../prisma/migrations/20261016120000_acoes_que_a_tela_decidia_por_nivel/migration.sql"
);

/** The file's commands, one at a time (the driver does not accept several at once). */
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

describe("migration of the actions the screen decided by level", () => {
  let wsId: string;
  const funcao: Record<string, string> = {};

  const createFuncao = async (key: string, level: number, isSystem = false) => {
    const r = await prisma.workflowRole.create({
      data: {
        workspaceId: wsId,
        key,
        name: key,
        level,
        isSystem,
        permissions: ["issue.view"],
        knownActions: [...BASELINE_KNOWN_ACTIONS],
      },
    });
    funcao[key] = r.id;
  };

  const readPermissoes = async (key: string) =>
    (await prisma.workflowRole.findUniqueOrThrow({ where: { id: funcao[key] } })).permissions as string[];

  beforeAll(async () => {
    await cleanDb();
    const owner = await createUser();
    wsId = (await createWorkspace(owner.id)).id;
    await createFuncao("coordenacao", 15);
    await createFuncao("suporte-ti", 12);
    await createFuncao("revisao", 8);
    await createFuncao("sistema-15", 15, true);
    await runMigracao();
    await runMigracao();
  });

  it("a role created in the screen with the Member level now exports", async () => {
    expect(await readPermissoes("coordenacao")).toEqual(["issue.view", "issue.export"]);
  });

  it("a role created in the screen with the IT level now uploads extensions", async () => {
    expect(await readPermissoes("suporte-ti")).toEqual(["issue.view", "extension.upload"]);
  });

  it("the other levels and the system roles do not change (boot handles those)", async () => {
    expect(await readPermissoes("revisao")).toEqual(["issue.view"]);
    expect(await readPermissoes("sistema-15")).toEqual(["issue.view"]);
  });
});
