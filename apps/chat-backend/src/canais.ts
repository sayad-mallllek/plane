/**
 * Support channels the chat knows about and the list filter by channel.
 *
 * A PBX call is a `ChatSession` with `channel = "phone"`: it enters the inbox,
 * the protocol and the history like any conversation. But on the other end there is
 * nobody typing, so everything that measures or demands a written reply (SLA,
 * inactivity, automatic queue) must leave it out with `WITHOUT_PHONE`.
 */

export const CHANNELS = { WHATSAPP: "whatsapp", NATIVE: "native", PHONE: "phone" } as const;
export type Channel = (typeof CHANNELS)[keyof typeof CHANNELS];

export const PHONE_CHANNEL = CHANNELS.PHONE;

/** Prisma `where` fragment for queries that do not apply to calls. */
export const WITHOUT_PHONE = { channel: { not: PHONE_CHANNEL } } as const;

const KNOWN_CHANNELS = new Set<string>(Object.values(CHANNELS));

export const isPhoneSession = (s: { channel: string }): boolean => s.channel === PHONE_CHANNEL;

/**
 * `?channel=phone` or `?channel=whatsapp,native`. Unknown channel is
 * ignored; if nothing is left, no filter is applied.
 */
export function parseChannelFilter(raw: unknown): { channel?: { in: string[] } } {
  const canais = String(raw ?? "")
    .split(",")
    .map((c) => c.trim())
    .filter((c) => KNOWN_CHANNELS.has(c));
  return canais.length ? { channel: { in: canais } } : {};
}
