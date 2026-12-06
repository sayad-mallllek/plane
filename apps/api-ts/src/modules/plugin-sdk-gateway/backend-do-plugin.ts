/**
 * Signed request to a plugin's backend (G3): the same envelope as the proxy
 * `ALL /plugin-sdk/backend/*`, so the Plane server can call the plugin on
 * someone's behalf. The plugin checks the signature and trusts the identity
 * and permission headers; the browser never sees the URL or the secret.
 */
import { createHash, createHmac, randomUUID } from "node:crypto";
import { readBridgeSecret } from "@modules/plugin-sdk-gateway/bridge-secret";

export type PedidoAoPlugin = {
  plugin: { id: string; manifest: unknown };
  user: { id: string; displayName?: string | null; email?: string | null };
  workspaceId: string | null;
  method: string;
  subPath: string;
  query?: Record<string, unknown>;
  body?: Buffer;
  contentType?: string | null;
  perms: string[];
  correlationId?: string | null;
};

export type RespostaDoPlugin =
  | { ok: true; resposta: Response; correlationId: string }
  | { ok: false; status: number; detail: string };

const SEM_BACKEND = { ok: false, status: 400, detail: "The plugin has no backend configured." } as const;
const SEM_SEGREDO = {
  ok: false,
  status: 503,
  detail: "This plugin's integration is unavailable. Notify the system administrator.",
} as const;
const INACESSIVEL = { ok: false, status: 502, detail: "Plugin backend unreachable." } as const;

const readBaseUrl = (manifest: unknown): string | undefined =>
  (manifest as { backend?: { baseUrl?: string } } | null)?.backend?.baseUrl;

export async function sendAoBackendDoPlugin(pedido: PedidoAoPlugin): Promise<RespostaDoPlugin> {
  const baseUrl = readBaseUrl(pedido.plugin.manifest);
  if (!baseUrl) return SEM_BACKEND;
  const bridgeSecret = readBridgeSecret();
  if (!bridgeSecret) {
    console.error(
      "[plugin-sdk] PLUGIN_BRIDGE_SECRET is not configured: the proxy to the plugin backend is turned off."
    );
    return SEM_SEGREDO;
  }

  const url = new URL(baseUrl + pedido.subPath);
  for (const [k, v] of Object.entries(pedido.query ?? {})) if (v != null) url.searchParams.set(k, String(v));

  const method = pedido.method.toUpperCase();
  const ts = Date.now().toString();
  const bodyHash = createHash("sha256")
    .update(pedido.body ?? Buffer.alloc(0))
    .digest("hex");
  const pluginKey = createHmac("sha256", bridgeSecret).update(pedido.plugin.id).digest("hex");
  const sigBase = [method, pedido.subPath, pedido.user.id, pedido.workspaceId ?? "", ts, bodyHash].join("|");
  const signature = createHmac("sha256", pluginKey).update(sigBase).digest("hex");
  const correlationId = pedido.correlationId ?? randomUUID();

  const headers: Record<string, string> = {
    "X-Plugin-Id": pedido.plugin.id,
    "X-Plugin-User": pedido.user.id,
    "X-Plugin-User-Name": pedido.user.displayName ?? "",
    "X-Plugin-User-Email": pedido.user.email ?? "",
    "X-Plugin-Workspace": pedido.workspaceId ?? "",
    "X-Plugin-Perms": pedido.perms.join(","),
    "X-Plugin-Timestamp": ts,
    "X-Plugin-Signature": signature,
    "X-Correlation-Id": correlationId,
  };
  if (pedido.contentType && pedido.body) headers["content-type"] = pedido.contentType;

  try {
    const resposta = await fetch(url.toString(), {
      method,
      headers,
      body: pedido.body ? new Uint8Array(pedido.body) : undefined,
    });
    return { ok: true, resposta, correlationId };
  } catch {
    return INACESSIVEL;
  }
}
