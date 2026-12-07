/**
 * Server status of the entities in the map panel: the pure rule (who is
 * online by the gateway connections) and the provider that talks to the gateway, with
 * `fetch` injected — no network.
 */
import { describe, expect, it, mock } from "bun:test";
import { buildStatusDasEntidades } from "@modules/painel-tv/servidores/status";
import {
  GATEWAY_PADRAO,
  createFonteDeStatusDeServidor,
  createFonteGatewayDeStatus,
} from "@modules/painel-tv/servidores/status.gateway";

const AGORA = new Date("2026-09-22T12:00:00.000Z");

const entidades = [
  { id: "uuid-a", nome: "Prefeitura A", legacyId: 3, sacCode: 3 },
  { id: "uuid-b", nome: "Prefeitura B", legacyId: 4, sacCode: 4 },
  { id: "uuid-c", nome: "Entidade nova", legacyId: null, sacCode: null },
];
const sacPorLegado = new Map([
  [3, 3],
  [4, 104],
]);

describe("status rule", () => {
  it("online when the entity has an open connection; offline when all have dropped", () => {
    const status = buildStatusDasEntidades({
      conexoes: [
        { entCodigo: 3, connected: true },
        { entCodigo: 104, connected: false },
      ],
      entidades,
      sacPorLegado,
    });
    expect(status).toEqual([
      { entityId: "uuid-a", online: true, conexoes: 1 },
      { entityId: "uuid-b", online: false, conexoes: 0 },
    ]);
  });

  it("an entity the gateway does not know stays out (no information, never red)", () => {
    const status = buildStatusDasEntidades({ conexoes: [{ entCodigo: 3, connected: true }], entidades, sacPorLegado });
    expect(status.map((s) => s.entityId)).toEqual(["uuid-a"]);
  });

  it("also understands the monitor list's `status` (healthy/down)", () => {
    const status = buildStatusDasEntidades({
      conexoes: [
        { entCodigo: 3, status: "healthy" },
        { entCodigo: 104, status: "down" },
      ],
      entidades,
      sacPorLegado,
    });
    expect(status.map((s) => s.online)).toEqual([true, false]);
  });

  it("the monitoring screen does not count as the customer's server", () => {
    const status = buildStatusDasEntidades({
      conexoes: [{ entCodigo: 3, connected: true, isMonitor: true }],
      entidades,
      sacPorLegado,
    });
    expect(status).toEqual([]);
  });
});

const resposta = (clients: unknown[]) =>
  new Response(JSON.stringify({ ok: true, data: { clients } }), { headers: { "content-type": "application/json" } });

describe("gateway provider", () => {
  it("queries `clients.list` with the admin token in the header", async () => {
    const buscar = mock(async () => resposta([{ entCodigo: 3, connected: true }]));
    const fonte = createFonteGatewayDeStatus({
      url: "https://gw.exemplo/",
      token: "token-de-teste",
      buscar: buscar as unknown as typeof fetch,
      agora: () => AGORA,
    });
    await fonte.findStatus([{ id: "uuid", nome: "Prefeitura", legacyId: 3, sacCode: 3 }], AGORA);
    const [url, init] = buscar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://gw.exemplo/admin/clients.list?limit=5000");
    expect((init.headers as Record<string, string>)["x-admin-token"]).toBe("token-de-teste");
  });

  it("one gateway query serves the panel's subsequent calls", async () => {
    const buscar = mock(async () => resposta([]));
    const fonte = createFonteGatewayDeStatus({
      url: "https://gw.exemplo",
      token: "t",
      buscar: buscar as unknown as typeof fetch,
      agora: () => AGORA,
    });
    await fonte.findStatus([], AGORA);
    await fonte.findStatus([], AGORA);
    expect(buscar).toHaveBeenCalledTimes(1);
  });

  it("without the gateway token, the source is the empty one", async () => {
    expect(await createFonteDeStatusDeServidor({}).findStatus(entidades, AGORA)).toEqual([]);
    expect(
      await createFonteDeStatusDeServidor({ GATEWAY_ADMIN_URL: "https://gw" }).findStatus(entidades, AGORA)
    ).toEqual([]);
  });

  it("the default address is the production gateway, where the bservers really are", () => {
    expect(GATEWAY_PADRAO).toBe("https://gwsocket.qualitysistemas.inf.br");
  });

  it("a gateway that is down does not take the map down: returns an empty list", async () => {
    const fonte = createFonteDeStatusDeServidor({
      GATEWAY_ADMIN_URL: "https://127.0.0.1:1/",
      GATEWAY_ADMIN_TOKEN: "t",
    });
    expect(await fonte.findStatus(entidades, AGORA)).toEqual([]);
  });
});
