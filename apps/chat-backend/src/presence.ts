// Availability:
//  - the company is within its (global) business hours and not on a break, AND
//  - the attendant is connected on the WS hub AND not marked invisible by an admin.
// Business hours are workspace-wide (BotConfig.businessHours/businessBreaks), not
// per-attendant.

import {connectedUserIds} from "@/ws/hub";
import prisma from "@db";
import {isFeriado, readFeriadosGravados} from "@/atendente/feriados";
import {readDataLocal, readInicioDoDia} from "@/atendente/fuso";

type Window = {weekday: number | string; start_time: string; end_time: string};

/** Time zone used when the workspace has none configured. */
const FUSO_PADRAO = process.env.TZ_PADRAO ?? "America/Campo_Grande";

const fusoPorWorkspace = new Map<string, string>();

/**
 * Workspace time zone, cached.
 *
 * The lookup is by slug because that is what the chat carries as `workspaceId`.
 * The value changes from year to year, in practice never — keeping it in memory avoids a
 * database round trip on every message the bot processes.
 */
export async function readFusoDoWorkspace(workspaceId: string): Promise<string> {
  const emCache = fusoPorWorkspace.get(workspaceId);
  if (emCache) return emCache;
  let fuso = FUSO_PADRAO;
  try {
    const linhas = (await prisma.$queryRaw`
      SELECT timezone FROM workspaces WHERE slug = ${workspaceId} AND deleted_at IS NULL LIMIT 1
    `) as Array<{timezone: string | null}>;
    fuso = linhas[0]?.timezone || FUSO_PADRAO;
  } catch {
    // Database unavailable: the default is already better than UTC.
  }
  fusoPorWorkspace.set(workspaceId, fuso);
  return fuso;
}

const DIAS: Record<string, number> = {Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6};

/**
 * Day of the week and minutes of the day IN THE COMPANY TIME ZONE.
 *
 * `new Date().getHours()` returns the container hour, which runs in UTC. The
 * schedule is registered in local time, so at 08:21 in Campo Grande the server
 * saw 12:21 and matched the lunch break (11:30–13:00): the bot answered
 * "we are outside business hours" in the middle of a working morning.
 */
function agoraNoFuso(fuso: string): {weekday: number; minutes: number} {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: fuso,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const valor = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? "";
  // "24" appears at midnight on some platforms with hour12:false.
  const hora = Number(valor("hour")) % 24;
  return {weekday: DIAS[valor("weekday")] ?? 0, minutes: hora * 60 + Number(valor("minute"))};
}

/**
 * Instant when "today" started, in the company time zone.
 *
 * The closed tab shows the current day; computing this in UTC would make the list
 * roll over at 9pm local, in the middle of the shift of people who work later.
 */
export async function inicioDoDiaNoFuso(workspaceId: string): Promise<Date> {
  const fuso = await readFusoDoWorkspace(workspaceId);
  return readInicioDoDia(readDataLocal(new Date(), fuso), fuso);
}

function toMinutes(hhmm: string): number {
  const [h, m] = (hhmm || "0:0").split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

/**
 * Is the company currently open (within a business-hours window, not on a break)?
 * A calendar holiday (src/atendente/feriados.ts) closes the whole day, even
 * without a registered schedule.
 */
export async function isWithinBusinessHours(workspaceId: string): Promise<boolean> {
  const cfg = await prisma.botConfig.findUnique({where: {workspaceId}});
  const fuso = await readFusoDoWorkspace(workspaceId);
  if (isFeriado(readFeriadosGravados(cfg?.holidays), readDataLocal(new Date(), fuso))) return false;
  const hours = ((cfg?.businessHours as Window[]) ?? []).filter(Boolean);
  // Not configured → always open.
  if (hours.length === 0) return true;
  const {weekday, minutes} = agoraNoFuso(fuso);
  const todays = hours.filter((h) => Number(h.weekday) === weekday);
  if (todays.length === 0) return false;
  const open = todays.some((h) => minutes >= toMinutes(h.start_time) && minutes < toMinutes(h.end_time));
  if (!open) return false;
  const breaks = ((cfg?.businessBreaks as Window[]) ?? []).filter((b) => Number(b.weekday) === weekday);
  return !breaks.some((b) => minutes >= toMinutes(b.start_time) && minutes < toMinutes(b.end_time));
}

/** Attendant ids that are connected to the WS AND not marked invisible. */
export async function availableAttendants(workspaceId: string, candidateUserIds: string[]): Promise<string[]> {
  const connected = connectedUserIds(workspaceId);
  let invisible = new Set<string>();
  try {
    const rows = await (prisma as any).attendantStatus.findMany({where: {workspaceId, isInvisible: true}, select: {userId: true}});
    invisible = new Set(rows.map((s: any) => s.userId));
  } catch {
    // attendantStatus table may not exist yet if migration hasn't run — treat everyone as visible.
  }
  return candidateUserIds.filter((id) => connected.has(id) && !invisible.has(id));
}
