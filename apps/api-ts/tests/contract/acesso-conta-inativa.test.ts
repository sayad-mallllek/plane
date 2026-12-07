/**
 * A deactivated account cannot enter the system.
 *
 * The database has hundreds of accounts that exist only so history has an
 * author: former employees and, mainly, external contacts — customers,
 * representatives, job applicants. They were imported as active and with the
 * default password, so any migrated customer could log in and receive a token.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { cleanDb } from "@tests/helpers/setup";
import { TEST_API_BASE_URL, createUser } from "@tests/helpers/factory";

const SENHA = "teste-acesso-123";

const entrar = (email: string, senha: string) =>
  fetch(`${TEST_API_BASE_URL}/auth/sign-in/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ email, password: senha }),
  });

describe("TestInactiveAccountAccess", () => {
  let ativoEmail: string;
  let inativoEmail: string;

  beforeAll(async () => {
    await cleanDb();
    const hash = await Bun.password.hash(SENHA, { algorithm: "bcrypt", cost: 4 });

    const ativo = await createUser({ email: "da-casa@plane.test" });
    ativoEmail = ativo.email!;
    await prisma.user.update({ where: { id: ativo.id }, data: { password: hash, isActive: true } });

    const inativo = await createUser({ email: "cliente-migrado@plane.test" });
    inativoEmail = inativo.email!;
    await prisma.user.update({ where: { id: inativo.id }, data: { password: hash, isActive: false } });
  });

  afterAll(() => cleanDb());

  it("active account logs in and receives a token", async () => {
    const res = await entrar(ativoEmail, SENHA);
    expect(res.status).toBe(200);
    expect(((await res.json()) as any).token).toBeTruthy();
  });

  it("inactive account is rejected even with the right password", async () => {
    const res = await entrar(inativoEmail, SENHA);
    expect(res.status).toBe(403);
    expect(((await res.json()) as any).token).toBeUndefined();
  });

  it("the rejection does not reveal that the account exists", async () => {
    const inativa = await (await entrar(inativoEmail, SENHA)).json() as any;
    const inexistente = await (await entrar("ninguem@plane.test", SENHA)).json() as any;
    expect(inativa.detail).toBe(inexistente.detail);
  });
});
