/**
 * Service protocol: `chat_sessions.protocol` is unique across the whole database
 * (the transcript is opened by `/sessions/by-protocol/:protocol/`, without a workspace),
 * so the day's sequence must also be a single one. With a counter per
 * workspace, two workspaces on the same day generated the same number and the second
 * service broke on creation. Runs against the database (DATABASE_URL).
 */
import { afterAll, describe, expect, test } from "bun:test";
import prisma from "@db";
import { nextProtocol } from "@/protocol";
import { cleanWorkspace, uniqueWorkspace } from "@tests/helpers/harness";

const espacoA = uniqueWorkspace("wsprotoa");
const espacoB = uniqueWorkspace("wsprotob");
const hoje = () => new Date().toISOString().slice(0, 10).replace(/-/g, "");
const sequencia = (protocolo: string) => Number(protocolo.split("-")[1]);

afterAll(async () => {
  await cleanWorkspace(espacoA);
  await cleanWorkspace(espacoB);
});

describe("nextProtocol", () => {
  test("two workspaces on the same day never receive the same protocol", async () => {
    const a = await nextProtocol();
    const b = await nextProtocol();
    await prisma.chatSession.create({ data: { workspaceId: espacoA, channel: "native", protocol: a } });
    await prisma.chatSession.create({ data: { workspaceId: espacoB, channel: "native", protocol: b } });
    expect(a).not.toBe(b);
    expect(a.startsWith(`${hoje()}-`)).toBe(true);
  });

  test("simultaneous openings receive distinct numbers", async () => {
    const protocolos = await Promise.all(Array.from({ length: 20 }, () => nextProtocol()));
    expect(new Set(protocolos).size).toBe(20);
  });

  // The jump is small on purpose: the counter is global and other tests on the
  // same database expect a 4-digit protocol.
  test("continues after the highest protocol already recorded that day", async () => {
    const adiante = sequencia(await nextProtocol()) + 5;
    const existente = `${hoje()}-${String(adiante).padStart(4, "0")}`;
    await prisma.chatSession.create({ data: { workspaceId: espacoA, channel: "native", protocol: existente } });
    expect(sequencia(await nextProtocol())).toBeGreaterThan(adiante);
  });
});
