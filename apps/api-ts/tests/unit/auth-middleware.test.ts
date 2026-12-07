/**
 * Authentication middleware.
 *
 * The sensitive point is the difference between "invalid credential" and "could not
 * verify the credential". A generic `catch` around the database query
 * turned unavailability into 401, which to the user showed up as a
 * random logout in the middle of work, and the front end even discarded the session.
 * A bad token is 401; a database outage is 503, which the front end treats as a
 * temporary failure.
 */
import { afterAll, afterEach, describe, expect, it, mock } from "bun:test";
import { Elysia } from "elysia";
import { SignJWT } from "jose";

const SEGREDO = new TextEncoder().encode(process.env.JWT_SECRET ?? "plane-jwt-secret-change-in-production");

const USUARIO = {
  id: "11111111-1111-1111-1111-111111111111",
  email: "auth@plane.test",
  displayName: "Auth",
  isInstanceAdmin: false,
  isSuperuser: false,
};

/** Swaps `@db` for a test double and returns the app already assembled with the middleware. */
async function montar(dubleUser: () => Promise<unknown>, dubleToken: () => Promise<unknown> = async () => null) {
  mock.module("@db", () => ({
    default: {
      user: { findUnique: dubleUser },
      apiToken: { findUnique: dubleToken, update: () => ({ catch: () => {} }) },
    },
  }));
  // Dynamic import AFTER the mock: the module captures `prisma` on evaluation.
  const { authPlugin } = await import("@middleware/auth?" + Math.random());
  return new Elysia().use(authPlugin).get("/quem-sou", ({ user, credencial }: any) => ({ id: user.id, credencial }));
}

const assinar = (sub: string) =>
  new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(sub).setExpirationTime("1h").sign(SEGREDO);

const chamar = (app: Elysia, headers: Record<string, string>) =>
  app.handle(new Request("http://local/quem-sou", { headers }));

describe("authPlugin", () => {
  // Bun's `mock.restore()` does NOT undo `mock.module`: the `@db` swap stays
  // in effect for all files loaded afterwards, including for the PRODUCTION
  // code (`utils/filters.ts` called `prisma.label.findMany` on an object
  // that only has `user` and `apiToken`). The symptom came and went depending on the
  // file order. Whoever made the mess cleans up: `@db` points back to the
  // real client, which src/db.ts keeps in globalThis.
  const devolverBanco = () => mock.module("@db", () => ({ default: (globalThis as any).__prisma }));

  afterEach(() => {
    mock.restore();
    devolverBanco();
  });
  afterAll(devolverBanco);

  it("accepts a valid JWT of an existing user", async () => {
    const app = await montar(async () => USUARIO);
    const res = await chamar(app, { authorization: `Bearer ${await assinar(USUARIO.id)}` });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: USUARIO.id, credencial: "sessao" });
  });

  // The logged-in person (session) and the script/integration (API key) follow
  // different rules: the comment before changing the stage only applies to the person.
  it("a valid API key is identified as such", async () => {
    const app = await montar(
      async () => USUARIO,
      async () => ({ id: "t1", expiredAt: null, user: { ...USUARIO, isActive: true } })
    );
    const res = await chamar(app, { "x-api-key": "plane_api_qualquer" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: USUARIO.id, credencial: "chave-de-api" });
  });

  it("a rejected API key falls back to the session, which counts as a session", async () => {
    const app = await montar(async () => USUARIO);
    const res = await chamar(app, {
      "x-api-key": "plane_api_invalida",
      authorization: `Bearer ${await assinar(USUARIO.id)}`,
    });
    expect(await res.json()).toEqual({ id: USUARIO.id, credencial: "sessao" });
  });

  it("also reads the JWT from the plane_auth cookie", async () => {
    const app = await montar(async () => USUARIO);
    const res = await chamar(app, { cookie: `plane_auth=${await assinar(USUARIO.id)}` });
    expect(res.status).toBe(200);
  });

  it("sem credencial nenhuma responde 401", async () => {
    const app = await montar(async () => USUARIO);
    expect((await chamar(app, {})).status).toBe(401);
  });

  it("token adulterado responde 401 sem sequer consultar o banco", async () => {
    let consultou = false;
    const app = await montar(async () => {
      consultou = true;
      return USUARIO;
    });
    const res = await chamar(app, { authorization: "Bearer nao.eh.jwt" });
    expect(res.status).toBe(401);
    expect(consultou).toBe(false);
  });

  it("a nonexistent (or inactive) user gets 401", async () => {
    const app = await montar(async () => null);
    const res = await chamar(app, { authorization: `Bearer ${await assinar(USUARIO.id)}` });
    expect(res.status).toBe(401);
  });

  it("a revoked session (password changed, freeze) gets 401", async () => {
    const app = await montar(async () => ({ ...USUARIO, tokenUpdatedAt: new Date() }));
    const res = await chamar(app, { authorization: `Bearer ${await assinar(USUARIO.id)}` });
    expect(res.status).toBe(401);
  });

  it("an API key of a frozen or inactive user gets 401", async () => {
    const app = await montar(
      async () => USUARIO,
      async () => ({ id: "t1", expiredAt: null, user: { ...USUARIO, isActive: false } })
    );
    const res = await chamar(app, { "x-api-key": "plane_api_qualquer" });
    expect(res.status).toBe(401);
  });

  it("database down gets 503, not 401", async () => {
    const app = await montar(async () => {
      throw new Error("Can't reach database server at plane-db:5432");
    });
    const res = await chamar(app, { authorization: `Bearer ${await assinar(USUARIO.id)}` });
    expect(res.status).toBe(503);
  });

  it("database down also becomes 503 on X-Api-Key authentication", async () => {
    const app = await montar(
      async () => USUARIO,
      async () => {
        throw new Error("connection pool timeout");
      }
    );
    const res = await chamar(app, { "x-api-key": "plane_api_qualquer" });
    expect(res.status).toBe(503);
  });
});
