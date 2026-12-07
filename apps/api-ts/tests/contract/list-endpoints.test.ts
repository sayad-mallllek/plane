/**
 * Contract of the LISTING routes.
 *
 * The response shape is NOT uniform: some routes return a bare array and others
 * a paginated envelope ({results, total_count, next_cursor, …}). The frontend
 * depends on that difference, so each route is pinned here — along with
 * pagination, filters, isolation between workspaces and authorization.
 */
import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import prisma from "@db";
import {cleanDb} from "@tests/helpers/setup";
import {
  addMember,
  apiClient,
  createApiToken,
  createCycle,
  createEntity,
  createIntakeIssue,
  createIssue,
  createLabel,
  createMemberWithToken,
  createModule,
  createProject,
  createState,
  createSticky,
  createTechnicalVisit,
  createUser,
  createWorkspace,
} from "@tests/helpers/factory";

type Envelope = {
  results: any[];
  total_count: number;
  total_results: number;
  next_cursor: string;
  prev_cursor: string;
  next_page_results: boolean;
  prev_page_results: boolean;
};

describe("Listing routes", () => {
  let client: ReturnType<typeof apiClient>;
  let adminId: string;
  let wsSlug: string;
  let workspaceId: string;
  let projectId: string;
  let otherProjectId: string;
  let cycleId: string;
  let issueComVersoes: string;
  let entityAtiva: string;
  let entityInativa: string;
  let technicianId: string;
  let visitAgendada: string;
  let visitConcluida: string;
  // second workspace, to prove isolation
  let otherSlug: string;
  let otherClient: ReturnType<typeof apiClient>;

  beforeAll(async () => {
    await cleanDb();
    const admin = await createUser();
    adminId = admin.id;
    client = apiClient((await createApiToken(admin.id)).token);
    const ws = await createWorkspace(admin.id);
    wsSlug = ws.slug;
    workspaceId = ws.id;

    projectId = (await createProject(ws.id, admin.id, {identifier: "MAIN"})).id;
    otherProjectId = (await createProject(ws.id, admin.id, {identifier: "SEC"})).id;

    await createLabel(projectId, workspaceId, {name: "Correção", slaHours: 16});
    await createLabel(projectId, workspaceId, {name: "Melhoria"});
    await createState(projectId, workspaceId, {name: "Aguardando cliente", group: "backlog"});
    cycleId = (await createCycle(projectId, workspaceId, admin.id, {name: "Ciclo 1"})).id;
    await createModule(projectId, workspaceId, {name: "Módulo 1"});
    await createSticky(workspaceId, admin.id, {title: "Lembrete"});
    issueComVersoes = (await createIssue(projectId, workspaceId, {name: "Chamado listável", sequenceId: 1})).id;
    await prisma.issueVersion.create({
      data: {
        issueId: issueComVersoes,
        workspaceId,
        projectId,
        ownedById: adminId,
        lastSavedAt: new Date(),
        name: "Chamado listável",
        descriptionHtml: "<p>Como o corpo era antes.</p>",
      },
    });
    await createIntakeIssue(projectId, workspaceId, {name: "Intake pendente", status: -2, createdById: admin.id});
    await createIntakeIssue(projectId, workspaceId, {name: "Intake aceito", status: 1, createdById: admin.id});

    entityAtiva = (await createEntity(ws.id, {name: "Cliente Ativo", isActive: true})).id;
    entityInativa = (await createEntity(ws.id, {name: "Cliente Inativo", isActive: false})).id;

    const tech = await createMemberWithToken(ws.id, 15, projectId, 15);
    technicianId = tech.user.id;
    visitAgendada = (
      await createTechnicalVisit(ws.id, {
        technicianId,
        entityId: entityAtiva,
        status: 0,
        scheduledDate: new Date("2026-05-10T09:00:00Z"),
        city: "Blumenau",
      })
    ).id;
    visitConcluida = (
      await createTechnicalVisit(ws.id, {
        technicianId: adminId,
        entityId: entityInativa,
        status: 2,
        scheduledDate: new Date("2026-07-20T09:00:00Z"),
        city: "Joinville",
      })
    ).id;

    await prisma.notification.createMany({
      data: [
        {
          workspaceId,
          projectId,
          receiverId: adminId,
          actorId: adminId,
          title: "Lida",
          entity: "issue",
          entityId: projectId,
          isRead: true,
        },
        {
          workspaceId,
          projectId,
          receiverId: adminId,
          actorId: adminId,
          title: "Não lida",
          entity: "issue",
          entityId: projectId,
          isRead: false,
        },
      ],
    });

    // Second workspace with equivalent data.
    const outsider = await createUser();
    const ws2 = await createWorkspace(outsider.id);
    otherSlug = ws2.slug;
    otherClient = apiClient((await createApiToken(outsider.id)).token);
    const project2 = await createProject(ws2.id, outsider.id, {identifier: "ALHE"});
    await createEntity(ws2.id, {name: "Entidade Alheia"});
    await createLabel(project2.id, ws2.id, {name: "Etiqueta Alheia"});
    await createIssue(project2.id, ws2.id, {name: "Chamado Alheio"});
    await createTechnicalVisit(ws2.id, {status: 0});
    await createSticky(ws2.id, outsider.id, {title: "Nota Alheia"});
  });

  afterAll(() => cleanDb());

  const ws = (p: string) => `/workspaces/${wsSlug}${p}`;
  const proj = (p: string) => `/workspaces/${wsSlug}/projects/${projectId}${p}`;

  async function getJson(path: string, c = client): Promise<any> {
    const res = await c.get(path);
    expect(res.status).toBe(200);
    return res.json();
  }

  function expectEnvelope(data: any): Envelope {
    expect(data.results).toBeInstanceOf(Array);
    expect(typeof data.total_count).toBe("number");
    expect(typeof data.next_cursor).toBe("string");
    expect(typeof data.prev_cursor).toBe("string");
    expect(typeof data.next_page_results).toBe("boolean");
    expect(typeof data.prev_page_results).toBe("boolean");
    return data as Envelope;
  }

  // ── Response shape ─────────────────────────────────────────────────────────

  describe("routes that return a bare ARRAY", () => {
    const arrayRoutes: [string, () => string][] = [
      // The store iterates the response with `for..of`; an envelope here breaks the screen.
      ["project pages", () => proj("/pages/")],
      // `fetchArchived`/`fetchFavorites` type the return as `TPage[]`.
      ["project archived pages", () => proj("/archived-pages/")],
      ["project favorite pages", () => proj("/favorite-pages/")],
      ["workspace archived pages", () => ws("/archived-pages/")],
      ["workspace favorite pages", () => ws("/favorite-pages/")],
      ["the user's workspaces", () => "/workspaces/"],
      ["projects", () => ws("/projects/")],
      ["workspace members", () => ws("/members/")],
      ["workspace invitations", () => ws("/invitations/")],
      ["workspace labels", () => ws("/labels/")],
      ["workspace states", () => ws("/states/")],
      ["workspace estimates", () => ws("/estimates/")],
      ["the user's favorites", () => ws("/user-favorites/")],
      ["recent visits", () => ws("/recent-visits/")],
      ["urgent tickets", () => ws("/urgent-issues/")],
      ["quick links", () => ws("/quick-links/")],
      ["ticket types", () => ws("/issue-types/")],
      ["ticket properties", () => ws("/issue-properties/")],
      ["workspace roles", () => ws("/roles/")],
      // `fetchWorkspaceCycles` also iterates the body directly — same `ICycle`
      // serialization as the project listing.
      ["workspace cycles", () => ws("/cycles/")],
      // `cycle.store.ts` calls `response.forEach(...)` directly on the body in
      // fetchAllCycles/fetchActiveCycle, and CycleService types the return as
      // `ICycle[]` — an envelope here left the cycle board empty.
      ["project cycles", () => proj("/cycles/")],
      // Same reason in fetchArchivedCycles.
      ["project archived cycles", () => proj("/archived-cycles/")],
      // `CycleService.addCycleToFavorites` and the favorites panel read the list
      // directly; there was no route yet.
      ["project favorite cycles", () => proj("/user-favorite-cycles/")],
      ["project states", () => proj("/states/")],
      ["project labels", () => proj("/labels/")],
      ["project modules", () => proj("/modules/")],
      ["project estimates", () => proj("/estimates/")],
      ["project members", () => proj("/members/")],
      ["project intakes", () => proj("/intakes/")],
      ["project favorite views", () => proj("/user-favorite-views/")],
      ["project deploy boards", () => proj("/deploy-boards/")],
      ["my workspaces", () => "/users/me/workspaces/"],
      ["my invitations", () => "/users/me/workspaces/invitations/"],
    ];

    it.each(arrayRoutes)("%s returns an array", async (_label, url) => {
      const data = await getJson(url());
      expect(data).toBeInstanceOf(Array);
    });

    it("project labels bring sla_hours and a stable order", async () => {
      const labels = await getJson(proj("/labels/"));
      expect(labels.map((l: any) => l.name).sort()).toEqual(["Correção", "Melhoria"]);
      expect(labels.find((l: any) => l.name === "Correção").sla_hours).toBe(16);
    });

    it("project states come sorted by sequence and without triage", async () => {
      const states = await getJson(proj("/states/"));
      const sequences = states.map((s: any) => s.sequence);
      expect([...sequences].sort((a: number, b: number) => a - b)).toEqual(sequences);
      expect(states.every((s: any) => s.project_id === projectId)).toBe(true);
    });

    it("project members bring the role", async () => {
      const members = await getJson(proj("/members/"));
      expect(members.length).toBeGreaterThan(0);
      expect(members.every((m: any) => typeof m.role === "number")).toBe(true);
    });
  });

  describe("routes that return a paginated ENVELOPE", () => {
    const envelopeRoutes: [string, () => string][] = [
      ["project members (workspace)", () => ws("/project-members/")],
      ["workspace modules", () => ws("/modules/")],
      ["stickies", () => ws("/stickies/")],
      ["favorites", () => ws("/favorites/")],
      ["workspace tickets", () => ws("/issues/")],
      ["detailed tickets", () => ws("/issues-detail/")],
      ["global intake", () => ws("/global-intake-issues/")],
      ["drafts", () => ws("/draft-issues/")],
      ["entities", () => ws("/entities/")],
      ["technical visits", () => ws("/technical-visits/")],
      ["workspace views", () => ws("/views/")],
      ["workspace pages", () => ws("/pages/")],
      ["webhooks", () => ws("/webhooks/")],
      ["import jobs", () => ws("/import-jobs/")],
      // The "Exportações anteriores" screen navigates by next_cursor/prev_cursor.
      ["export history", () => ws("/export-issues/")],
      ["analytic views", () => ws("/analytic-view/")],
      ["notifications", () => ws("/users/notifications/")],
      ["project tickets", () => proj("/issues/")],
      // The tickets of a cycle stay in an envelope: the ticket store reads
      // `results`/`total_count` to paginate the board.
      ["cycle tickets", () => proj(`/cycles/${cycleId}/cycle-issues/`)],
      ["project invitations", () => proj("/invitations/")],
      ["project views", () => proj("/views/")],
      ["project inbox", () => proj("/inbox-issues/")],
      ["intake work items", () => proj("/intake-work-items/")],
      // The description version selector reads `results`
      // (TDescriptionVersionsListResponse); while the route returned a bare
      // array it never saw a single version. The three routes are the same read.
      ["description versions", () => proj(`/issues/${issueComVersoes}/description-versions/`)],
      ["description versions (work-items)", () => proj(`/work-items/${issueComVersoes}/description-versions/`)],
      ["description versions (intake)", () => proj(`/intake-work-items/${issueComVersoes}/description-versions/`)],
      ["widgets", () => "/widgets/"],
      ["plugins", () => "/plugins/"],
      ["API tokens", () => "/users/api-tokens/"],
    ];

    it.each(envelopeRoutes)("%s returns an envelope", async (_label, url) => {
      expectEnvelope(await getJson(url()));
    });

    it("description versions come inside `results`, with author and previous HTML", async () => {
      const page = expectEnvelope(await getJson(proj(`/issues/${issueComVersoes}/description-versions/`)));
      expect(page.results).toHaveLength(1);
      expect(page.results[0].description_html).toBe("<p>Como o corpo era antes.</p>");
      expect(page.results[0].owned_by).toBe(adminId);
    });

    it("custom-webhooks returns only `results`", async () => {
      const data = await getJson(ws("/custom-webhooks/"));
      expect(data.results).toBeInstanceOf(Array);
    });

  });

  // ── Pagination ─────────────────────────────────────────────────────────────

  describe("cursor pagination", () => {
    it("entities: navigates page by page keeping total_count", async () => {
      const first = expectEnvelope(await getJson(ws("/entities/?cursor=1:0:0")));
      expect(first.results).toHaveLength(1);
      expect(first.total_count).toBe(2);
      expect(first.next_cursor).toBe("1:1:0");
      expect(first.next_page_results).toBe(true);
      expect(first.prev_page_results).toBe(false);

      const second = expectEnvelope(await getJson(ws(`/entities/?cursor=${first.next_cursor}`)));
      expect(second.results).toHaveLength(1);
      expect(second.next_page_results).toBe(false);
      expect(second.prev_page_results).toBe(true);
      expect(second.results[0].id).not.toBe(first.results[0].id);
    });

    it("entities: a nonexistent page returns empty without zeroing the total", async () => {
      const page = expectEnvelope(await getJson(ws("/entities/?cursor=1:50:0")));
      expect(page.results).toEqual([]);
      expect(page.total_count).toBe(2);
    });

    it("technical visits honour the cursor", async () => {
      const page = expectEnvelope(await getJson(ws("/technical-visits/?cursor=1:0:0")));
      expect(page.results).toHaveLength(1);
      expect(page.total_count).toBe(2);
    });

    it("global intake honours per_page", async () => {
      const page = expectEnvelope(await getJson(ws("/global-intake-issues/?per_page=1")));
      expect(page.results).toHaveLength(1);
      expect(page.next_cursor).toBe("1:1:0");
    });
  });

  // ── Filters per route ──────────────────────────────────────────────────────

  describe("entity filters", () => {
    it("is_active=true brings only the active ones", async () => {
      const page = expectEnvelope(await getJson(ws("/entities/?is_active=true")));
      expect(page.results.map((e: any) => e.id)).toEqual([entityAtiva]);
      expect(page.total_count).toBe(1);
    });

    it("is_active=false brings only the inactive ones", async () => {
      const page = expectEnvelope(await getJson(ws("/entities/?is_active=false")));
      expect(page.results.map((e: any) => e.id)).toEqual([entityInativa]);
    });

    it("with no filter it brings all, sorted by name", async () => {
      const page = expectEnvelope(await getJson(ws("/entities/")));
      expect(page.results.map((e: any) => e.name)).toEqual(["Cliente Ativo", "Cliente Inativo"]);
    });
  });

  describe("technical visit filters", () => {
    it("status", async () => {
      const page = expectEnvelope(await getJson(ws("/technical-visits/?status=2")));
      expect(page.results.map((v: any) => v.id)).toEqual([visitConcluida]);
    });

    it("technician_id", async () => {
      const page = expectEnvelope(await getJson(ws(`/technical-visits/?technician_id=${technicianId}`)));
      expect(page.results.map((v: any) => v.id)).toEqual([visitAgendada]);
    });

    it("entity_id", async () => {
      const page = expectEnvelope(await getJson(ws(`/technical-visits/?entity_id=${entityInativa}`)));
      expect(page.results.map((v: any) => v.id)).toEqual([visitConcluida]);
    });

    it("date_from/date_to range", async () => {
      const page = expectEnvelope(
        await getJson(ws("/technical-visits/?date_from=2026-01-01&date_to=2026-06-01")),
      );
      expect(page.results.map((v: any) => v.id)).toEqual([visitAgendada]);
    });

    it("status + technician combined without a match return empty", async () => {
      const page = expectEnvelope(await getJson(ws(`/technical-visits/?status=2&technician_id=${technicianId}`)));
      expect(page.results).toEqual([]);
      expect(page.total_count).toBe(0);
    });

    it("a nonexistent status returns empty", async () => {
      const page = expectEnvelope(await getJson(ws("/technical-visits/?status=99")));
      expect(page.results).toEqual([]);
    });
  });

  describe("notification filters", () => {
    it("read=true / read=false", async () => {
      const lidas = expectEnvelope(await getJson(ws("/users/notifications/?read=true")));
      expect(lidas.results.map((n: any) => n.title)).toEqual(["Lida"]);
      const naoLidas = expectEnvelope(await getJson(ws("/users/notifications/?read=false")));
      expect(naoLidas.results.map((n: any) => n.title)).toEqual(["Não lida"]);
    });

    it("with no filter it brings both", async () => {
      const page = expectEnvelope(await getJson(ws("/users/notifications/")));
      expect(page.total_count).toBe(2);
    });

    it("an invalid value in `read` is ignored", async () => {
      const page = expectEnvelope(await getJson(ws("/users/notifications/?read=talvez")));
      expect(page.total_count).toBe(2);
    });

    it("unread counter", async () => {
      const data = await getJson(ws("/users/notifications/unread/"));
      expect(data.count).toBe(1);
    });

    it("another user does not see someone else's notifications", async () => {
      const stranger = await createMemberWithToken(workspaceId, 15);
      const page = expectEnvelope(await getJson(ws("/users/notifications/"), apiClient(stranger.token)));
      expect(page.results).toEqual([]);
    });
  });

  describe("intake filters", () => {
    it("global intake brings only the pending ones by default", async () => {
      const page = expectEnvelope(await getJson(ws("/global-intake-issues/")));
      expect(page.results.every((r: any) => r.status === -2)).toBe(true);
      expect(page.total_count).toBe(1);
    });

    it("status=1 brings the accepted ones", async () => {
      const page = expectEnvelope(await getJson(ws("/global-intake-issues/?status=1")));
      expect(page.results.map((r: any) => r.status)).toEqual([1]);
    });

    it("status as CSV accepts several", async () => {
      const page = expectEnvelope(await getJson(ws("/global-intake-issues/?status=-2,1")));
      expect(page.total_count).toBe(2);
    });

    it("project inbox without a filter brings every intake record", async () => {
      const page = expectEnvelope(await getJson(proj("/inbox-issues/")));
      expect(page.total_count).toBe(2);
    });

    it("project inbox filters by status", async () => {
      const page = expectEnvelope(await getJson(proj("/inbox-issues/?status=1")));
      expect(page.total_count).toBe(1);
      expect(page.results[0].status).toBe(1);
    });

    it("project inbox without intake returns an empty list", async () => {
      const page = expectEnvelope(
        await getJson(`/workspaces/${wsSlug}/projects/${otherProjectId}/inbox-issues/`),
      );
      expect(page.results).toEqual([]);
      expect(page.total_count).toBe(0);
    });
  });

  describe("stickies are per user", () => {
    it("the owner sees their own note", async () => {
      const page = expectEnvelope(await getJson(ws("/stickies/")));
      expect(page.results.map((s: any) => s.name ?? s.title)).toContain("Lembrete");
    });

    it("another member of the same workspace does not see someone else's notes", async () => {
      const stranger = await createMemberWithToken(workspaceId, 15);
      const page = expectEnvelope(await getJson(ws("/stickies/"), apiClient(stranger.token)));
      expect(page.results).toEqual([]);
    });
  });

  // ── Isolation between workspaces ───────────────────────────────────────────

  describe("isolation between workspaces", () => {
    it("entities from another workspace do not appear", async () => {
      const page = expectEnvelope(await getJson(ws("/entities/")));
      expect(page.results.some((e: any) => e.name === "Entidade Alheia")).toBe(false);
    });

    it("labels from another workspace do not appear", async () => {
      const labels = await getJson(ws("/labels/"));
      expect(labels.some((l: any) => l.name === "Etiqueta Alheia")).toBe(false);
    });

    it("visits from another workspace do not appear", async () => {
      const page = expectEnvelope(await getJson(ws("/technical-visits/")));
      expect(page.total_count).toBe(2);
    });

    it("projects from another workspace do not appear", async () => {
      const projects = await getJson(ws("/projects/"));
      expect(projects.every((p: any) => p.workspace_id === workspaceId || p.workspace === workspaceId)).toBe(true);
      expect(projects.some((p: any) => p.identifier === "ALHE")).toBe(false);
    });

    it("the other workspace sees only its own data", async () => {
      const page = expectEnvelope(await getJson(`/workspaces/${otherSlug}/entities/`, otherClient));
      expect(page.results.map((e: any) => e.name)).toEqual(["Entidade Alheia"]);
    });

    it("stickies do not leak between workspaces", async () => {
      const page = expectEnvelope(await getJson(`/workspaces/${otherSlug}/stickies/`, otherClient));
      expect(page.results.map((s: any) => s.name ?? s.title)).toEqual(["Nota Alheia"]);
    });
  });

  // ── Authorization ──────────────────────────────────────────────────────────

  describe("authorization", () => {
    const protectedRoutes = [
      () => ws("/entities/"),
      () => ws("/technical-visits/"),
      () => ws("/stickies/"),
      () => ws("/labels/"),
      () => ws("/members/"),
      () => ws("/users/notifications/"),
      () => ws("/issues/"),
      () => ws("/cycles/"),
    ];

    it.each(protectedRoutes.map((r, i) => [i, r] as const))("route %i returns 401 without a token", async (_i, url) => {
      const anon = apiClient("nao-existe");
      expect((await anon.get(url())).status).toBe(401);
    });

    it.each(protectedRoutes.map((r, i) => [i, r] as const))(
      "route %i returns 403 for whoever is not a member",
      async (_i, url) => {
        const res = await otherClient.get(url());
        expect(res.status).toBe(403);
      },
    );

    it("a nonexistent workspace returns 404", async () => {
      expect((await client.get("/workspaces/slug-que-nao-existe/entities/")).status).toBe(404);
      expect((await client.get("/workspaces/slug-que-nao-existe/technical-visits/")).status).toBe(404);
    });

    it("a nonexistent project returns 404 in the project listings", async () => {
      const missing = `/workspaces/${wsSlug}/projects/00000000-0000-0000-0000-000000000000`;
      expect((await client.get(`${missing}/labels/`)).status).toBe(404);
      expect((await client.get(`${missing}/states/`)).status).toBe(404);
      expect((await client.get(`${missing}/cycles/`)).status).toBe(404);
    });

    it("a workspace member without access to the project gets 403 in the project listings", async () => {
      const stranger = await createMemberWithToken(workspaceId, 15);
      const strangerClient = apiClient(stranger.token);
      expect((await strangerClient.get(proj("/labels/"))).status).toBe(403);
      expect((await strangerClient.get(proj("/states/"))).status).toBe(403);
    });

    it("a viewer (role 5) still reads the project listings", async () => {
      const guest = await createUser();
      const token = await createApiToken(guest.id);
      await addMember(workspaceId, guest.id, 5, projectId, 5);
      const guestClient = apiClient(token.token);
      expect((await guestClient.get(proj("/labels/"))).status).toBe(200);
      expect((await guestClient.get(proj("/issues/"))).status).toBe(200);
    });
  });
});
