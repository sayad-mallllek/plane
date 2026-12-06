/**
 * Secret shared between the platform and each plugin's backend: each plugin's key
 * is `HMAC(PLUGIN_BRIDGE_SECRET, pluginId)`. There is no default value: a publicly
 * known secret would let anyone forge the signed identity the plugin
 * backend trusts. Without the variable, the proxy responds 503.
 */
export const readBridgeSecret = (env: Record<string, string | undefined> = process.env): string | null =>
  env.PLUGIN_BRIDGE_SECRET?.trim() || null;
