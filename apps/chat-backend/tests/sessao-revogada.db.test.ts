/**
 * The chat respects Plane session revocation: a token issued before the password
 * change, the freeze or the "sign out everywhere" does not open the chat.
 * Uses the shared database and deletes what it created.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { SignJWT } from "jose";
import prisma from "@db";
import { verifyPlaneJwt } from "@/auth";
import { uniqueWorkspace } from "@tests/helpers/harness";

const SECRET = new TextEncoder().encode(process.env.JWT_SECRET ?? "plane-jwt-secret-change-in-production");
const marca = uniqueWorkspace("sessao");
const MARCO = new Date("2026-09-22T12:00:00.500Z");

const signToken = (userId: string, tv?: number) =>
  new SignJWT(tv === undefined ? {} : { tv })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setExpirationTime("1h")
    .sign(SECRET);

const createUser = async (nome: string, tokenUpdatedAt: Date | null, isActive = true): Promise<string> => {
  const [linha] = (await prisma.$queryRaw`
    INSERT INTO users (id, created_at, updated_at, email, username, display_name, first_name, last_name, password,
                       is_active, is_email_verified, is_password_autoset, is_instance_admin, is_superuser, is_staff,
                       token_updated_at)
    VALUES (gen_random_uuid(), now(), now(), ${`${nome}-${marca}@teste.local`}, ${`${nome}-${marca}`}, ${nome}, ${nome},
            '', 'x', ${isActive}, true, false, false, false, false, ${tokenUpdatedAt})
    RETURNING id::text AS id`) as Array<{ id: string }>;
  return linha.id;
};

const ids = { nunca: "", revogado: "", inativo: "" };

beforeAll(async () => {
  ids.nunca = await createUser("nunca", null);
  ids.revogado = await createUser("revogado", MARCO);
  ids.inativo = await createUser("inativo", null, false);
});

afterAll(async () => {
  await prisma.$executeRaw`DELETE FROM users WHERE email LIKE ${`%-${marca}@teste.local`}`;
});

describe("verifyPlaneJwt", () => {
  it("a never revoked user enters with an old token, without version", async () => {
    expect((await verifyPlaneJwt(await signToken(ids.nunca)))?.id).toBe(ids.nunca);
  });

  it("a token from before the revocation does not enter", async () => {
    expect(await verifyPlaneJwt(await signToken(ids.revogado))).toBeNull();
    expect(await verifyPlaneJwt(await signToken(ids.revogado, MARCO.getTime() - 1))).toBeNull();
  });

  it("the current version token enters", async () => {
    expect((await verifyPlaneJwt(await signToken(ids.revogado, MARCO.getTime())))?.id).toBe(ids.revogado);
  });

  it("a deactivated or frozen account does not enter", async () => {
    expect(await verifyPlaneJwt(await signToken(ids.inativo))).toBeNull();
  });
});
