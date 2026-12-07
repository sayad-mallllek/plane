/**
 * Search infrastructure (FTS + trigram). ensureSearchIndexes runs on boot and
 * on an authenticated reindex route, so it must be idempotent and never
 * take the application down when a statement fails.
 */
import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import prisma from "@db";
import {cleanDb} from "@tests/helpers/setup";
import {createIssue, createProject, createUser, createWorkspace} from "@tests/helpers/factory";
import {
  findChamados,
  chaveDoChamado,
  COMMENT_FTS_DOC_C,
  ISSUE_FTS_DOC,
  ISSUE_FTS_DOC_I,
  PT_FTS_CONFIG,
  ensureSearchIndexes,
} from "@utils/search";

describe("document expressions", () => {
  it("use the pt_unaccent configuration", () => {
    expect(PT_FTS_CONFIG).toBe("pt_unaccent");
    expect(ISSUE_FTS_DOC).toContain(`to_tsvector('pt_unaccent'`);
    expect(COMMENT_FTS_DOC_C).toContain("c.comment_stripped");
  });

  it("the variant with alias `i` is identical, just qualified", () => {
    expect(ISSUE_FTS_DOC_I).toBe(ISSUE_FTS_DOC.replace(/coalesce\(/g, "coalesce(i."));
  });

  it("the ticket document covers title, description and legacy number", () => {
    for (const col of ["name", "description_stripped", "legacy_ticket_number"]) {
      expect(ISSUE_FTS_DOC).toContain(col);
    }
  });
});

describe("ensureSearchIndexes", () => {
  beforeAll(() => cleanDb());
  afterAll(() => cleanDb());

  it("creates extensions, configuration and indexes without error", async () => {
    const result = await ensureSearchIndexes();
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.applied.some((s) => s.includes("pg_trgm"))).toBe(true);
    expect(result.applied.some((s) => s.includes("idx_issues_fts"))).toBe(true);
    expect(result.applied).toContain("ANALYZE issues");
  });

  it("is idempotent (a second run also finishes ok)", async () => {
    const result = await ensureSearchIndexes();
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("analyze=false pula o ANALYZE", async () => {
    const result = await ensureSearchIndexes(false);
    expect(result.ok).toBe(true);
    expect(result.applied).not.toContain("ANALYZE issues");
    expect(result.applied).not.toContain("ANALYZE issue_comments");
  });

  it("actually creates the FTS index and the text configuration", async () => {
    const idx = await prisma.$queryRawUnsafe<{indexname: string}[]>(
      `SELECT indexname FROM pg_indexes WHERE indexname = 'idx_issues_fts'`,
    );
    expect(idx).toHaveLength(1);
    const cfg = await prisma.$queryRawUnsafe<{cfgname: string}[]>(
      `SELECT cfgname FROM pg_ts_config WHERE cfgname = '${PT_FTS_CONFIG}'`,
    );
    expect(cfg).toHaveLength(1);
  });

  it("the indexed document matches an unaccented search (unaccent)", async () => {
    const user = await createUser();
    const ws = await createWorkspace(user.id);
    const project = await createProject(ws.id, user.id);
    await createIssue(project.id, ws.id, {name: "Manutenção de impressora", descriptionStripped: "trocar o toner"});

    const rows = await prisma.$queryRawUnsafe<{id: string}[]>(
      `SELECT id FROM issues WHERE ${ISSUE_FTS_DOC} @@ websearch_to_tsquery('${PT_FTS_CONFIG}', 'manutencao')`,
    );
    expect(rows).toHaveLength(1);
  });

  it("search by legacy number uses the same document", async () => {
    const user = await createUser();
    const ws = await createWorkspace(user.id);
    const project = await createProject(ws.id, user.id);
    await createIssue(project.id, ws.id, {name: "Chamado antigo", legacyTicketNumber: "458325"});

    const rows = await prisma.$queryRawUnsafe<{id: string}[]>(
      `SELECT id FROM issues WHERE ${ISSUE_FTS_DOC} @@ websearch_to_tsquery('${PT_FTS_CONFIG}', '458325')`,
    );
    expect(rows).toHaveLength(1);
  });
});

describe("chaveDoChamado", () => {
  it("reads the composite key as it appears on screen", () => {
    expect(chaveDoChamado("ALMOXA-954")).toEqual({identificador: "ALMOXA", sequencial: 954});
  });

  // The identifier comes out as typed; whoever compares case-insensitively is
  // a consulta (`upper(p.identifier) = upper(...)`).
  it("accepts the spellings people type", () => {
    for (const digitado of ["almoxa-954", "ALMOXA 954", "almoxa 954", "ALMOXA_954", "  ALMOXA - 954  "]) {
      const chave = chaveDoChamado(digitado);
      expect(chave?.identificador.toUpperCase()).toBe("ALMOXA");
      expect(chave?.sequencial).toBe(954);
    }
  });

  it("does not confuse a legacy number or loose text with a ticket key", () => {
    for (const digitado of ["500-2026", "954", "Cálculo IPTU", "", "-954", "ALMOXA-"]) {
      expect(chaveDoChamado(digitado)).toBeNull();
    }
  });
});

describe("findChamados", () => {
  // The ticket from the defect: ALMOXA-954 "Cálculo IPTU", no legacy number. Searching
  // by the composite key found nothing, because the palette search only looked at
  // title and legacy number.
  let workspaceId = "";
  let chamadoId = "";
  let legadoId = "";

  beforeAll(async () => {
    await cleanDb();
    await ensureSearchIndexes(false);
    const user = await createUser();
    const ws = await createWorkspace(user.id);
    workspaceId = ws.id;
    const almox = await createProject(ws.id, user.id, {name: "Almoxarifado", identifier: "ALMOXA"});
    const siart = await createProject(ws.id, user.id, {name: "SIART Web", identifier: "SIARTW"});
    chamadoId = (await createIssue(almox.id, ws.id, {name: "Cálculo IPTU", sequenceId: 954})).id;
    legadoId = (await createIssue(siart.id, ws.id, {name: "Projeção", sequenceId: 32, legacyTicketNumber: "500-2026"}))
      .id;
    await createIssue(almox.id, ws.id, {name: "Saída de produtos", sequenceId: 51, legacyTicketNumber: "954-2025"});
  });

  afterAll(() => cleanDb());

  it("finds by the composite key the person copies from the screen", async () => {
    const achados = await findChamados(workspaceId, "ALMOXA-954", 10);
    expect(achados[0]?.id).toBe(chamadoId);
  });

  it("finds by the spellings people type", async () => {
    for (const digitado of ["almoxa-954", "ALMOXA 954", "#ALMOXA-954"]) {
      const achados = await findChamados(workspaceId, digitado, 10);
      expect(achados[0]?.id).toBe(chamadoId);
    }
  });

  it("still finds by the legacy ticket number", async () => {
    for (const digitado of ["500-2026", "500/2026", "#500-2026"]) {
      const achados = await findChamados(workspaceId, digitado, 10);
      expect(achados[0]?.id).toBe(legadoId);
    }
  });

  it("a loose number still finds the legacy numbers that contain it", async () => {
    const achados = await findChamados(workspaceId, "954", 10);
    expect(achados.map((c) => c.legacy_ticket_number)).toContain("954-2025");
  });

  it("returns the project and state together, which is what both routes serialize", async () => {
    const [achado] = await findChamados(workspaceId, "ALMOXA-954", 10);
    expect(achado.project_identifier).toBe("ALMOXA");
    expect(achado.sequence_id).toBe(954);
    expect(achado.name).toBe("Cálculo IPTU");
  });

  it("finds by the ticket annual number (N-YYYY), also in loose spellings", async () => {
    const chamado = await prisma.issue.findUniqueOrThrow({where: {id: chamadoId}});
    const numero = `${chamado.ticketSequence}-${chamado.ticketYear}`;
    for (const digitado of [numero, `#${numero}`, numero.replace("-", "/")]) {
      const achados = await findChamados(workspaceId, digitado, 10);
      expect(achados[0]?.id).toBe(chamadoId);
      expect(achados[0]?.ticket_number).toBe(numero);
    }
  });

  it("an empty term searches for nothing", async () => {
    expect(await findChamados(workspaceId, "   ", 10)).toEqual([]);
  });
});
