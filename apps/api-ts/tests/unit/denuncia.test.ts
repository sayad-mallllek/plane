/**
 * Internal report: validation, day without time, and the critical point, the
 * anonymous one carries nothing linking to the author (no id, no time, no event). Mocked DAO; no database.
 */
import { describe, expect, it, mock } from "bun:test";
import { formatDiaLocal, validateDenunciaInput } from "@modules/denuncia/denuncia.rules";
import { createDenunciaService, type DenunciaDeps } from "@modules/denuncia/denuncia.service";

const WS = "11111111-1111-4111-8111-111111111111";

describe("formatDiaLocal", () => {
  it("stores only the day, in the company time zone", () => {
    // 01:30 UTC on the 23rd is still the 22nd in Campo Grande (UTC-4).
    expect(formatDiaLocal(new Date("2026-09-23T01:30:00.000Z"), "America/Campo_Grande")).toBe("2026-09-22");
    expect(formatDiaLocal(new Date("2026-09-23T13:59:59.999Z"), "America/Campo_Grande")).toBe("2026-09-23");
  });
});

describe("validateDenunciaInput", () => {
  it("accepts title, description, and the anonymous option", () => {
    const { data, errors } = validateDenunciaInput({ title: " Assédio ", description: "Relato", is_anonymous: true });
    expect(errors).toEqual([]);
    expect(data).toEqual({ title: "Assédio", description: "Relato", isAnonymous: true });
  });

  it("title and description are required; title up to 200", () => {
    const { errors } = validateDenunciaInput({ title: "x".repeat(201), description: " " });
    expect(errors).toEqual([
      { path: "title", message: "The title can be at most 200 characters." },
      { path: "description", message: "Describe what happened." },
    ]);
    expect(validateDenunciaInput({}).errors.map((e) => e.path)).toEqual(["title", "description"]);
  });

  it("without the option checked, it is not anonymous", () => {
    expect(validateDenunciaInput({ title: "a", description: "b" }).data.isAnonymous).toBe(false);
  });
});

const makeService = (over: Record<string, unknown> = {}) => {
  const dao = {
    create: mock(async (data: any) => ({ id: "d1", ...data })),
    findMany: mock(async () => []),
    count: mock(async () => 0),
    findUsuarios: mock(async () => [{ id: "autor", displayName: "Ana" }]),
    ...over,
  } as unknown as DenunciaDeps["dao"];
  const service = createDenunciaService({
    dao,
    now: () => new Date("2026-09-22T15:47:12.345Z"),
    timeZone: "America/Campo_Grande",
  });
  return { service, dao };
};

describe("DenunciaService.create", () => {
  it("anonymous: stores WITHOUT an author and only with the day", async () => {
    const { service, dao } = makeService();
    const dto = await service.create(
      { workspaceId: WS, userId: "autor" },
      {
        title: "t",
        description: "d",
        is_anonymous: true,
      }
    );
    const gravado = (dao.create as any).mock.calls[0][0];
    expect(gravado).toEqual({
      workspaceId: WS,
      title: "t",
      description: "d",
      isAnonymous: true,
      authorId: null,
      reportedOn: new Date("2026-09-22T00:00:00.000Z"),
    });
    expect(JSON.stringify(gravado)).not.toContain("autor");
    expect(dto).toEqual({ id: "d1", title: "t", is_anonymous: true, reported_on: "2026-09-22" });
  });

  it("identified: stores the author, also only with the day", async () => {
    const { service, dao } = makeService();
    await service.create({ workspaceId: WS, userId: "autor" }, { title: "t", description: "d" });
    expect((dao.create as any).mock.calls[0][0]).toMatchObject({ authorId: "autor", isAnonymous: false });
  });
});

describe("DenunciaService.list", () => {
  it("shows the author only for the identified one; the anonymous comes without an author", async () => {
    const dia = new Date("2026-09-22T00:00:00.000Z");
    const { service } = makeService({
      findMany: mock(async () => [
        { id: "a", workspaceId: WS, title: "A", description: "x", isAnonymous: true, authorId: null, reportedOn: dia },
        {
          id: "b",
          workspaceId: WS,
          title: "B",
          description: "y",
          isAnonymous: false,
          authorId: "autor",
          reportedOn: dia,
        },
      ]),
      count: mock(async () => 2),
    });
    const pagina = (await service.list(WS, {})) as any;
    expect(pagina.results).toEqual([
      { id: "a", title: "A", description: "x", is_anonymous: true, reported_on: "2026-09-22", author: null },
      {
        id: "b",
        title: "B",
        description: "y",
        is_anonymous: false,
        reported_on: "2026-09-22",
        author: { id: "autor", display_name: "Ana" },
      },
    ]);
  });
});
