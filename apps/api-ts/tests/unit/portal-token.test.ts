/**
 * The customer portal badge.
 *
 * It is another badge, on purpose: the portal account is NOT a Plane user and its
 * token cannot open any authenticated product route. The role stored
 * inside the token is what separates the two worlds.
 */
import { describe, expect, it } from "bun:test";
import { SignJWT } from "jose";
import { signTokenDoPortal, readTokenDoPortal } from "@modules/portal/token";

const CONTA = "3b0f4d2e-1c2a-4b5c-8d9e-0f1a2b3c4d5e";
const ESPACO = "9a8b7c6d-5e4f-4a3b-2c1d-0e9f8a7b6c5d";

describe("portal token", () => {
  it("says again whose it is, from which workspace and which session version", async () => {
    const lido = await readTokenDoPortal(await signTokenDoPortal(CONTA, ESPACO, 1_700_000_000_000));
    expect(lido).toEqual({ contaId: CONTA, workspaceId: ESPACO, versao: 1_700_000_000_000 });
  });

  it("an account that never changed its password comes out with version 0", async () => {
    const lido = await readTokenDoPortal(await signTokenDoPortal(CONTA, ESPACO, null));
    expect(lido?.versao).toBe(0);
  });

  it("rejects a Plane token, which does not carry the portal role", async () => {
    const doPlane = await new SignJWT({ email: "cliente@exemplo.com" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(CONTA)
      .setIssuedAt()
      .setExpirationTime("7d")
      .sign(new TextEncoder().encode(process.env.JWT_SECRET ?? "plane-jwt-secret-change-in-production"));
    expect(await readTokenDoPortal(doPlane)).toBeNull();
  });

  it("rejects a tampered, empty or missing token", async () => {
    expect(await readTokenDoPortal("nada disso")).toBeNull();
    expect(await readTokenDoPortal("")).toBeNull();
    expect(await readTokenDoPortal(null)).toBeNull();
  });
});
