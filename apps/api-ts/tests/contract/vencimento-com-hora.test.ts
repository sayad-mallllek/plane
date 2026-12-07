/**
 * Due date (`target_date`) with time.
 *
 * Product owner's request: "some of our demands have deadlines of only
 * hours". The column was always `DateTime` and the SLA always calculated a precise instant —
 * whoever threw the time away was the serialization, which trimmed
 * `target_date` to the date, and the input, which read "2026-09-30" as midnight.
 *
 * What these tests lock:
 *
 *  1. output in full ISO, round trip;
 *  2. date only on input = END of the day (whoever writes "30/09" is counting on
 *     the whole day 30 — midnight would take the day away from them);
 *  3. SLA of a few hours due the same day, with the time intact;
 *  4. delay measured by hour, not by day;
 *  5. period filter reaching whoever is due at the end of the day — that was what `lte`
 *     interpreted as 00:00 left out;
 *  6. whoever still sends only the date keeps working.
 */
import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {cleanDb} from "@tests/helpers/setup";
import {apiClient, createApiToken, createLabel, createProject, createUser, createWorkspace} from "@tests/helpers/factory";
import {dataLocal, fimDoDia, inicioDeHoje} from "@utils/prazo";

/** Full ISO, with milliseconds and timezone — the format the API now returns. */
const ISO_COMPLETO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const HORA = 60 * 60 * 1000;

/** `YYYY-MM-DD` of today in the office timezone. */
const hoje = () => dataLocal(new Date());

describe("Due date with time", () => {
  let client: ReturnType<typeof apiClient>;
  let wsId: string;
  let wsSlug: string;
  let projectId: string;

  beforeAll(async () => {
    await cleanDb();
    const user = await createUser();
    const token = await createApiToken(user.id);
    const ws = await createWorkspace(user.id);
    wsId = ws.id;
    wsSlug = ws.slug;
    projectId = (await createProject(ws.id, user.id)).id;
    client = apiClient(token.token);
  });

  afterAll(() => cleanDb());

  const urlDoProjeto = (id: string) => `/workspaces/${wsSlug}/projects/${id}/issues/`;
  const issuesUrl = () => urlDoProjeto(projectId);

  /**
   * New project within the same workspace. The listings are trimmed by
   * project, so each filter scenario stays isolated without cleaning the database.
   */
  async function projetoIsolado(): Promise<string> {
    const dono = await createUser();
    const projeto = await createProject(wsId, dono.id);
    return projeto.id;
  }

  /** New workspace with its own owner — the home counts per user and workspace. */
  async function espacoIsolado() {
    const user = await createUser();
    const token = await createApiToken(user.id);
    const ws = await createWorkspace(user.id);
    const projeto = await createProject(ws.id, user.id);
    return {
      cliente: apiClient(token.token),
      slug: ws.slug,
      url: `/workspaces/${ws.slug}/projects/${projeto.id}/issues/`,
    };
  }

  async function criar(corpo: Record<string, unknown>, url = issuesUrl()) {
    const res = await client.post(url, corpo);
    expect(res.status).toBe(201);
    return (await res.json()) as any;
  }

  async function ler(id: string) {
    const res = await client.get(`${issuesUrl()}${id}/`);
    expect(res.status).toBe(200);
    return (await res.json()) as any;
  }

  const nomes = (envelope: any) => envelope.results.map((i: any) => i.name);

  // ── 1. Round trip with time ────────────────────────────────────────────────

  describe("stores and reads with time", () => {
    it("keeps the exact instant it received, in ISO", async () => {
      const prazo = "2026-09-30T14:30:00.000Z";
      const criado = await criar({name: "Corrigir emissão de nota", target_date: prazo});

      expect(criado.target_date).toBe(prazo);
      expect(await ler(criado.id)).toMatchObject({target_date: prazo});
    });

    it("accepts ISO with a timezone offset and normalizes to UTC", async () => {
      const criado = await criar({name: "Prazo com fuso explícito", target_date: "2026-09-30T14:00:00-04:00"});
      expect(criado.target_date).toBe("2026-09-30T18:00:00.000Z");
    });

    it("ISO without a timezone is read on the office clock, not the process one", async () => {
      // An integration that sends "2026-09-30T14:00" means 2pm local. Read
      // as UTC — which is the container timezone — the deadline would appear at 10am.
      const criado = await criar({name: "Prazo sem fuso", target_date: "2026-09-30T14:00"});
      const lido = new Date(criado.target_date);

      expect(dataLocal(lido)).toBe("2026-09-30");
      expect(lido.getTime()).toBe(new Date("2026-09-30T14:00:00-04:00").getTime());
    });

    it("PATCH changes only the time and the change persists", async () => {
      const criado = await criar({name: "Antecipar prazo", target_date: "2026-09-30T18:00:00.000Z"});

      const res = await client.patch(`${issuesUrl()}${criado.id}/`, {target_date: "2026-09-30T14:00:00.000Z"});
      expect(res.status).toBe(200);
      expect(await ler(criado.id)).toMatchObject({target_date: "2026-09-30T14:00:00.000Z"});
    });

    it("changing only the time enters the activity trail", async () => {
      // The trail compared only the day: moving from 6pm to 2pm on the same day
      // left no trace at all.
      const criado = await criar({name: "Trilha da hora", target_date: "2026-09-30T18:00:00.000Z"});
      await client.patch(`${issuesUrl()}${criado.id}/`, {target_date: "2026-09-30T14:00:00.000Z"});

      const atividades = (await (await client.get(`${issuesUrl()}${criado.id}/activities/`)).json()) as any;
      const lista = Array.isArray(atividades) ? atividades : (atividades.results ?? []);
      expect(lista.some((a: any) => a.field === "target_date")).toBe(true);
    });

    it("absent deadline and removed deadline remain null", async () => {
      const semPrazo = await criar({name: "Sem prazo"});
      expect(semPrazo.target_date).toBeNull();

      const comPrazo = await criar({name: "Prazo removido", target_date: "2026-09-30T14:00:00.000Z"});
      await client.patch(`${issuesUrl()}${comPrazo.id}/`, {target_date: null});
      expect(await ler(comPrazo.id)).toMatchObject({target_date: null});
    });
  });

  // ── 2. Date only = end of the day ──────────────────────────────────────────

  describe("a date without a time is valid until the end of the day", () => {
    it('"2026-09-30" becomes 23:59:59.999 of day 30 in the office timezone', async () => {
      const criado = await criar({name: "Prazo em data pura", target_date: "2026-09-30"});
      const lido = new Date(criado.target_date);

      expect(lido.getTime()).toBe(fimDoDia(2026, 9, 30).getTime());
      expect(dataLocal(lido)).toBe("2026-09-30");
    });

    it("the requested day is not born overdue", async () => {
      // The rule exists for this: midnight of day 30 would take the whole
      // day 30 away from the person, which is exactly what they asked for by writing "30/09".
      const criado = await criar({name: "Vence hoje, em data pura", target_date: hoje()});
      expect(new Date(criado.target_date).getTime()).toBeGreaterThan(Date.now());
    });

    it("the day remains the same on the way in and out", async () => {
      // Timezone regression: storing as end of the day and reading it back must not
      // push the date to the next day.
      for (const dia of ["2026-01-01", "2026-06-15", "2026-12-31"]) {
        const criado = await criar({name: `Prazo ${dia}`, target_date: dia});
        expect(dataLocal(new Date(criado.target_date))).toBe(dia);
      }
    });
  });

  // ── 3. SLA of a few hours ──────────────────────────────────────────────────

  describe("SLA in hours", () => {
    it("a 4h label is due the same day, with the time preserved", async () => {
      const projeto = await projetoIsolado();
      const etiqueta = await createLabel(projeto, wsId, {name: "Urgência de 4 horas", slaHours: 4});

      const criado = await criar({name: "Sistema fora do ar", label_ids: [etiqueta.id], priority: "none"}, urlDoProjeto(projeto));

      expect(criado.target_date).not.toBeNull();
      const vencimento = new Date(criado.target_date);
      const abertura = new Date(criado.created_at);

      // The SLA always calculated the instant; before, the serialization trimmed it and
      // "due at 1pm" reached the screen as "due today", without time.
      expect(vencimento.getTime() - abertura.getTime()).toBe(4 * HORA);
      expect(criado.target_date).toMatch(ISO_COMPLETO);
      expect(dataLocal(vencimento)).toBe(dataLocal(new Date(abertura.getTime() + 4 * HORA)));
    });

    it("a deadline informed by the user takes precedence over the SLA", async () => {
      const projeto = await projetoIsolado();
      const etiqueta = await createLabel(projeto, wsId, {name: "SLA de 8 horas", slaHours: 8});

      const criado = await criar(
        {name: "Prazo combinado com o cliente", label_ids: [etiqueta.id], target_date: "2026-09-30T14:00:00.000Z"},
        urlDoProjeto(projeto),
      );
      expect(criado.target_date).toBe("2026-09-30T14:00:00.000Z");
    });
  });

  // ── 4. Delay measured by hour ──────────────────────────────────────────────

  describe("delay counts the hour", () => {
    it("whoever was due earlier today is already overdue; whoever is due at the end of the day is not", async () => {
      const {cliente, slug, url} = await espacoIsolado();

      // One hour ago, without slipping to yesterday if the test runs at dawn.
      const venceuHaPouco = new Date(Math.max(inicioDeHoje().getTime(), Date.now() - HORA));

      await cliente.post(url, {name: "Venceu às 14h", target_date: venceuHaPouco.toISOString()});
      await cliente.post(url, {name: "Vence no fim do dia", target_date: hoje()});

      const resumo = (await (await cliente.get(`/workspaces/${slug}/home-summary/`)).json()) as any;

      // The old cutoff was `< start of today`: neither of the two counted as
      // overdue, because the day had not turned yet.
      expect(resumo.meus_atrasados).toBe(1);
      // And what is still due today cannot be counted in both numbers.
      expect(resumo.meus_vencem_hoje).toBe(1);

      const atrasados = (await (await cliente.get(`/workspaces/${slug}/home-overdue/`)).json()) as any[];
      expect(atrasados.map((c) => c.name)).toEqual(["Venceu às 14h"]);
    });
  });

  // ── 5. Period filter ───────────────────────────────────────────────────────

  describe("period filter sees the whole day", () => {
    it("a range ending today catches whoever is due at the end of today", async () => {
      const projeto = await projetoIsolado();
      const url = urlDoProjeto(projeto);
      const dia = hoje();

      await criar({name: "Vence no fim do dia", target_date: dia}, url);
      await criar({name: "Vence semana que vem", target_date: dataLocal(inicioDeHoje(7))}, url);

      // `lte` read as 00:00 returned an empty list: the request is due at 23:59.
      expect(nomes(await (await client.get(`${url}?target_date=${dia};${dia}`)).json())).toEqual(["Vence no fim do dia"]);
      expect(nomes(await (await client.get(`${url}?target_date=${dia};before`)).json())).toEqual(["Vence no fim do dia"]);
    });

    it("a loose date covers the whole day, not an instant", async () => {
      const projeto = await projetoIsolado();
      const url = urlDoProjeto(projeto);

      await criar({name: "Vence ao meio-dia", target_date: "2026-09-30T12:00"}, url);
      await criar({name: "Vence no dia seguinte", target_date: "2026-10-01T12:00"}, url);

      // Before it was an exact equality against 2026-09-30T00:00Z — it matched nothing.
      expect(nomes(await (await client.get(`${url}?target_date=2026-09-30`)).json())).toEqual(["Vence ao meio-dia"]);
    });

    it("`after` remains inclusive on the informed day", async () => {
      const projeto = await projetoIsolado();
      const url = urlDoProjeto(projeto);

      await criar({name: "Cedo no dia 30", target_date: "2026-09-30T00:30"}, url);
      await criar({name: "Dia 29", target_date: "2026-09-29T12:00"}, url);

      expect(nomes(await (await client.get(`${url}?target_date=2026-09-30;after`)).json())).toEqual(["Cedo no dia 30"]);
    });

    it("sorts by the instant, not by the day", async () => {
      const projeto = await projetoIsolado();
      const url = urlDoProjeto(projeto);

      await criar({name: "Às 18h", target_date: "2026-09-30T18:00"}, url);
      await criar({name: "Às 9h", target_date: "2026-09-30T09:00"}, url);
      await criar({name: "Às 14h", target_date: "2026-09-30T14:00"}, url);

      expect(nomes(await (await client.get(`${url}?order_by=target_date`)).json())).toEqual(["Às 9h", "Às 14h", "Às 18h"]);
    });
  });

  // ── 6. Compatibility ───────────────────────────────────────────────────────

  describe("compatibility with whoever sends only the date", () => {
    it("the old format remains accepted and coexists with the new one", async () => {
      const projeto = await projetoIsolado();
      const url = urlDoProjeto(projeto);

      const antigo = await criar({name: "Integração antiga", target_date: "2026-09-30"}, url);
      expect(dataLocal(new Date(antigo.target_date))).toBe("2026-09-30");

      await criar({name: "Formato novo", target_date: "2026-09-29T09:00:00.000Z"}, url);
      expect(nomes(await (await client.get(`${url}?order_by=target_date`)).json())).toEqual(["Formato novo", "Integração antiga"]);
    });

    it("an unreadable date does not break the route nor store junk", async () => {
      const criado = await criar({name: "Prazo ilegível", target_date: "trinta de setembro"});
      expect(criado.target_date).toBeNull();
    });
  });
});
