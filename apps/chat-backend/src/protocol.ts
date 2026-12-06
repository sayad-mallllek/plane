import prisma from "@db";

// Conversation protocol: YYYYMMDD-####, sequential per DAY and unique across the whole
// database. It is global on purpose: `chat_sessions.protocol` is unique and the
// transcript opens by `/sessions/by-protocol/:protocol/`, without a workspace. A
// per-workspace counter made two workspaces collide on the same day.
//
// One row per day (`workspace_id` = GLOBAL) and the `INSERT ... ON CONFLICT`
// locks the row, so simultaneous openings never repeat a number. The MAX of the
// protocols already saved that day only matters on the first opening: it avoids
// colliding with the numbers the old per-workspace counters already gave today.
const GLOBAL = "__global__";

export async function nextProtocol(): Promise<string> {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const [{ seq }] = await prisma.$queryRaw<{ seq: number }[]>`
    INSERT INTO chat_protocol_counters (id, workspace_id, day, seq)
    VALUES (
      gen_random_uuid(),
      ${GLOBAL},
      ${day},
      COALESCE((
        SELECT MAX(split_part(protocol, '-', 2)::int)
          FROM chat_sessions
         WHERE protocol ~ ('^' || ${day} || '-[0-9]+$')
      ), 0) + 1
    )
    ON CONFLICT (workspace_id, day)
    DO UPDATE SET seq = GREATEST(chat_protocol_counters.seq + 1, EXCLUDED.seq)
    RETURNING seq`;
  return `${day}-${String(seq).padStart(4, "0")}`;
}
