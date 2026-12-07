/**
 * User profile, session revocation, "forgot my password" by email,
 * SMTP configuration and user freezing.
 *
 * The server under test must start with EMAIL_TRANSPORT=fake and this
 * process's EMAIL_OUTBOX_DIR: that is where the reset link shows up.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { cleanDb } from "@tests/helpers/setup";
import { prismaReal } from "@tests/helpers/prisma-real";
import {
  TEST_API_BASE_URL,
  addMember,
  apiClient,
  createApiToken,
  createUser,
  createWorkspace,
} from "@tests/helpers/factory";
import { SENHA, postForm, setPassword, signIn, withBearer } from "@tests/helpers/session";
import { clearFakeOutbox, readFakeOutbox } from "@utils/email-transport";

const prisma = () => prismaReal();

async function findResetLinkInOutbox(to: string) {
  const caixa = await readFakeOutbox();
  const email = caixa.findLast((m) => m.to === to);
  if (!email) throw new Error(`Nenhum e-mail para ${to} na caixa de saída.`);
  const url = new URL(email.text.match(/https?:\/\/\S+reset-password\S+/)![0]);
  return { uidb64: url.searchParams.get("uidb64")!, token: url.searchParams.get("token")! };
}

describe("user profile", () => {
  let client: ReturnType<typeof apiClient>;

  beforeAll(async () => {
    await cleanDb();
    const user = await createUser();
    client = apiClient((await createApiToken(user.id)).token);
  });

  it("stores and returns phone, mobile, birthday and nickname", async () => {
    const res = await client.patch("/users/me/", {
      phone: "(67) 3333-4444",
      mobile_phone: "(67) 99999-0000",
      birth_date: "1990-05-17",
      nickname: "Zé",
    });
    expect(res.status).toBe(200);
    const me = (await (await client.get("/users/me/")).json()) as any;
    expect(me).toMatchObject({
      phone: "(67) 3333-4444",
      mobile_phone: "(67) 99999-0000",
      mobile_number: "(67) 99999-0000",
      birth_date: "1990-05-17",
      nickname: "Zé",
    });
  });

  it("an invalid birthday comes back on the field", async () => {
    const res = await client.patch("/users/me/", { birth_date: "31/02/1990" });
    expect(res.status).toBe(400);
    const body = (await res.json()) as any;
    expect(body.errors).toEqual([{ path: "birth_date", message: expect.any(String) }]);
  });

  it("clearing the field stores null", async () => {
    await client.patch("/users/me/", { nickname: "" });
    const me = (await (await client.get("/users/me/")).json()) as any;
    expect(me.nickname).toBeNull();
  });
});

describe("session revocation", () => {
  let email: string;
  let userId: string;

  beforeAll(async () => {
    await cleanDb();
    const user = await createUser();
    await createWorkspace(user.id);
    email = user.email;
    userId = user.id;
    await setPassword(user.id);
  });

  it("changing the password drops the other sessions and keeps the current one", async () => {
    const outraSessao = await signIn(email);
    const atual = await signIn(email);
    const res = await withBearer(atual, "/auth/change-password/", {
      method: "POST",
      body: JSON.stringify({ old_password: SENHA, new_password: "Outra-Senha-2026!" }),
    });
    expect(res.status).toBe(200);
    const novoCookie = res.headers.get("set-cookie") ?? "";
    const novoToken = decodeURIComponent(novoCookie.match(/plane_auth=([^;]+)/)![1]);

    expect((await withBearer(outraSessao, "/api/v1/users/me/")).status).toBe(401);
    expect((await withBearer(novoToken, "/api/v1/users/me/")).status).toBe(200);
    await setPassword(userId);
  });

  it("signing out everywhere also revokes the current session", async () => {
    const token = await signIn(email);
    const res = await withBearer(token, "/auth/sign-out-everywhere/", { method: "POST" });
    expect(res.status).toBe(204);
    expect((await withBearer(token, "/api/v1/users/me/")).status).toBe(401);
  });
});

describe("forgot my password", () => {
  let email: string;
  let userId: string;

  beforeAll(async () => {
    await cleanDb();
    const user = await createUser();
    await createWorkspace(user.id);
    email = user.email;
    userId = user.id;
  });

  beforeEach(async () => {
    await setPassword(userId);
    await clearFakeOutbox();
    await prisma().passwordResetToken.deleteMany({});
  });

  afterAll(() => prisma().passwordResetToken.deleteMany({}));

  const askReset = (alvo: string) =>
    fetch(`${TEST_API_BASE_URL}/auth/forgot-password/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: alvo }),
    });

  it("sends the link and the link changes the password only once", async () => {
    const sessaoAntiga = await signIn(email);
    expect((await askReset(email.toUpperCase())).status).toBe(200);

    const { uidb64, token } = await findResetLinkInOutbox(email);
    expect(token).toBeTruthy();
    const gravado = await prisma().passwordResetToken.findFirst({ where: { subjectId: userId } });
    expect(gravado?.tokenHash).not.toBe(token);

    const res = await postForm(`/auth/reset-password/${uidb64}/${token}/`, { password: "Nova-Senha-2026!" });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/?success=true");
    await signIn(email, "Nova-Senha-2026!");
    expect((await withBearer(sessaoAntiga, "/api/v1/users/me/")).status).toBe(401);

    const denovo = await postForm(`/auth/reset-password/${uidb64}/${token}/`, { password: "Outra-2026!!" });
    expect(denovo.headers.get("location")).toContain("error_code=5125");
  });

  it("an unknown email responds the same and sends nothing", async () => {
    const res = await askReset("ninguem@plane.test");
    expect(res.status).toBe(200);
    expect(await readFakeOutbox()).toHaveLength(0);
  });

  it("an expired token is refused with the expiration code", async () => {
    await askReset(email);
    const { uidb64, token } = await findResetLinkInOutbox(email);
    await prisma().passwordResetToken.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    const res = await postForm(`/auth/reset-password/${uidb64}/${token}/`, { password: "Nova-Senha-2026!" });
    expect(res.headers.get("location")).toContain("error_code=5130");
  });

  it("a short password comes back to the screen with the weak-password code", async () => {
    await askReset(email);
    const { uidb64, token } = await findResetLinkInOutbox(email);
    const res = await postForm(`/auth/reset-password/${uidb64}/${token}/`, { password: "123" });
    const location = res.headers.get("location") ?? "";
    expect(location).toContain("error_code=5021");
    expect(location).toContain(`uidb64=${uidb64}`);
    // The token remains valid: the person just needs to pick a better password.
    const ok = await postForm(`/auth/reset-password/${uidb64}/${token}/`, { password: "Nova-Senha-2026!" });
    expect(ok.headers.get("location")).toBe("/?success=true");
  });

  it("another user's token does not work", async () => {
    await askReset(email);
    const { token } = await findResetLinkInOutbox(email);
    const outro = await createUser();
    const uidOutro = Buffer.from(outro.id).toString("base64url");
    const res = await postForm(`/auth/reset-password/${uidOutro}/${token}/`, { password: "Nova-Senha-2026!" });
    expect(res.headers.get("location")).toContain("error_code=5125");
  });
});

describe("email configuration", () => {
  let admin: ReturnType<typeof apiClient>;
  let membro: ReturnType<typeof apiClient>;
  let slug: string;
  let adminEmail: string;

  beforeAll(async () => {
    await cleanDb();
    const user = await createUser();
    adminEmail = user.email;
    const ws = await createWorkspace(user.id);
    slug = ws.slug;
    admin = apiClient((await createApiToken(user.id)).token);
    const comum = await createUser();
    await addMember(ws.id, comum.id, 15);
    membro = apiClient((await createApiToken(comum.id)).token);
    await clearFakeOutbox();
    // The SMTP configuration lives in the instance record. When the test database
    // has none, the test creates one and deletes it at the end (other tests rely on its absence).
    const existing = await prisma().instance.findFirst();
    createdInstanceId = existing
      ? null
      : (await prisma().instance.create({ data: { instanceId: `teste-${crypto.randomUUID()}`, isSetupDone: true } }))
          .id;
  });

  let createdInstanceId: string | null = null;

  afterAll(async () => {
    if (createdInstanceId) {
      await prisma().instance.delete({ where: { id: createdInstanceId } });
      return;
    }
    const instance = await prisma().instance.findFirst();
    if (!instance) return;
    const { smtp: _smtp, ...resto } = (instance.configurations as any) ?? {};
    await prisma().instance.update({ where: { id: instance.id }, data: { configurations: resto } });
  });

  it("only an administrator sees and changes it", async () => {
    expect((await membro.get(`/workspaces/${slug}/email-config/`)).status).toBe(403);
    expect((await membro.patch(`/workspaces/${slug}/email-config/`, { host: "x" })).status).toBe(403);
  });

  it("stores without returning the password and keeps the password when it comes empty", async () => {
    const res = await admin.patch(`/workspaces/${slug}/email-config/`, {
      host: "smtp.teste.local",
      port: 2525,
      username: "usuario",
      password: "segredo",
      from_address: "suporte@teste.local",
      from_name: "Suporte",
      security: "starttls",
    });
    expect(res.status).toBe(200);
    await admin.patch(`/workspaces/${slug}/email-config/`, { host: "smtp2.teste.local", password: "" });
    const cfg = (await (await admin.get(`/workspaces/${slug}/email-config/`)).json()) as any;
    expect(cfg).toMatchObject({
      host: "smtp2.teste.local",
      port: 2525,
      has_password: true,
      origin: "instance",
      is_configured: true,
    });
    expect(cfg.password).toBeUndefined();
  });

  it("an invalid sender comes back on the field", async () => {
    const res = await admin.patch(`/workspaces/${slug}/email-config/`, { host: "h", from_address: "nao-e-email" });
    expect(res.status).toBe(400);
    expect(((await res.json()) as any).errors[0].path).toBe("from_address");
  });

  it("the test sends an email to whoever asked", async () => {
    const res = await admin.post(`/workspaces/${slug}/email-config/test/`, {});
    expect(res.status).toBe(200);
    const caixa = await readFakeOutbox();
    expect(caixa.at(-1)).toMatchObject({ to: adminEmail, from: "suporte@teste.local" });
  });
});
