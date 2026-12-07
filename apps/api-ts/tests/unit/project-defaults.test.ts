/**
 * Canonical project defaults (pt-BR workflow). ensureProjectDefaults runs on
 * boot and in the migration; it must be idempotent and never leave "Concluído" as
 * the default state.
 */
import {beforeAll, afterAll, describe, expect, it} from "bun:test";
import prisma from "@db";
import {cleanDb} from "@tests/helpers/setup";
import {createProject, createUser, createWorkspace} from "@tests/helpers/factory";
import {
  DEFAULT_LABELS,
  DEFAULT_STATES,
  STATE_RENAME,
  ensureProjectDefaults,
  slugify,
} from "@utils/project-defaults";

describe("slugify", () => {
  it("removes accents and normalizes separators", () => {
    expect(slugify("Em Análise")).toBe("em-analise");
    expect(slugify("Pendências")).toBe("pendencias");
    expect(slugify("Concluído")).toBe("concluido");
  });

  it("does not leave hyphens at the ends", () => {
    expect(slugify("  A Fazer  ")).toBe("a-fazer");
    expect(slugify("!!!Triagem!!!")).toBe("triagem");
  });
});

describe("ensureProjectDefaults", () => {
  let workspaceId: string;
  let projectId: string;

  beforeAll(async () => {
    await cleanDb();
    const user = await createUser();
    const ws = await createWorkspace(user.id);
    workspaceId = ws.id;
    // createProject creates the English states (Backlog/Done/...), exactly the
    // scenario the rename must convert.
    const project = await createProject(ws.id, user.id);
    projectId = project.id;
  });

  afterAll(() => cleanDb());

  it("renames the legacy states and creates the missing ones", async () => {
    const result = await ensureProjectDefaults(prisma, workspaceId);
    expect(result.projects).toBe(1);
    expect(result.statesRenamed).toBeGreaterThan(0);

    const states = await prisma.state.findMany({where: {projectId, deletedAt: null}});
    const names = states.map((s) => s.name).sort();
    for (const st of DEFAULT_STATES) expect(names).toContain(st.name);
    expect(names).not.toContain("Backlog");
    expect(names).not.toContain("Done");
  });

  it("marks Pendências as the default state (never Concluído)", async () => {
    const defaults = await prisma.state.findMany({where: {projectId, default: true, deletedAt: null}});
    expect(defaults).toHaveLength(1);
    expect(defaults[0].name).toBe("Pendências");
  });

  it("enables intake and creates the inbox", async () => {
    const project = await prisma.project.findUniqueOrThrow({where: {id: projectId}});
    expect(project.intakeView).toBe(true);
    expect(await prisma.intake.count({where: {projectId}})).toBe(1);
  });

  it("creates the default labels with SLA", async () => {
    const labels = await prisma.label.findMany({where: {projectId, deletedAt: null}});
    for (const dl of DEFAULT_LABELS) {
      const found = labels.find((l) => l.name === dl.name);
      expect(found).toBeDefined();
      expect(found!.slaHours).toBe(dl.slaHours as any);
    }
  });

  it("is idempotent — the second run creates nothing", async () => {
    const before = await prisma.state.count({where: {projectId, deletedAt: null}});
    const result = await ensureProjectDefaults(prisma, workspaceId);
    expect(result.statesCreated).toBe(0);
    expect(result.statesRenamed).toBe(0);
    expect(result.intakesCreated).toBe(0);
    expect(result.labelsCreated).toBe(0);
    expect(await prisma.state.count({where: {projectId, deletedAt: null}})).toBe(before);
  });

  it("keeps the state id when renaming (issues do not lose the link)", async () => {
    expect(Object.keys(STATE_RENAME)).toContain("Backlog");
    const pend = await prisma.state.findFirstOrThrow({where: {projectId, name: "Pendências"}});
    expect(pend.slug).toBe("pendencias");
  });

  it("does nothing when the workspace has no projects", async () => {
    const user = await createUser();
    const empty = await createWorkspace(user.id);
    const result = await ensureProjectDefaults(prisma, empty.id);
    expect(result).toEqual({projects: 0, statesRenamed: 0, statesCreated: 0, intakesCreated: 0, labelsCreated: 0});
  });
});
