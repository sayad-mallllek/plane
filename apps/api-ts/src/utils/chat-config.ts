/**
 * Chat configuration, stored in `Instance.configurations.chat`.
 *
 * Single source of reading: the Settings screen and the Useful links page
 * need the same answer to "is chat support turned on?".
 */
import prisma from "@db";

export type TChatConfig = { enabled: boolean; api_url: string; ws_url: string };

export async function readChatConfig(): Promise<TChatConfig> {
  const instance = await prisma.instance.findFirst({ select: { configurations: true } });
  const cfg = ((instance?.configurations as any)?.chat ?? {}) as Record<string, unknown>;
  return {
    enabled: Boolean(cfg.enabled),
    api_url: (cfg.api_url as string) ?? "",
    ws_url: (cfg.ws_url as string) ?? "",
  };
}
