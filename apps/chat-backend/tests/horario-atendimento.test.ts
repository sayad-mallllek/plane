/**
 * Business hours evaluated in the company timezone, not the server's.
 *
 * The container runs in UTC. With the schedule registered in local time (07:30–17:30,
 * break 11:30–13:00), at 08:21 in Campo Grande the server saw 12:21 and matched
 * the lunch break: the bot replied "we are outside business hours"
 * in the middle of a work morning.
 */
import { afterEach, describe, expect, it, mock } from "bun:test";
import * as dbVerdadeiro from "@db";
import * as hubVerdadeiro from "@/ws/hub";

const HORARIO_COMERCIAL = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start_time: "07:30", end_time: "17:30" }));
const ALMOCO = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start_time: "11:30", end_time: "13:00" }));

/** Builds the module with the clock stopped at an instant and a workspace timezone. */
async function comRelogio(instanteISO: string, fuso: string, config: Record<string, unknown> | null = {}) {
  const Original = Date;
  // @ts-expect-error — controlled clock replacement, undone in afterEach
  globalThis.Date = class extends Original {
    constructor(...args: any[]) {
      // @ts-expect-error — dynamic pass-through to the original Date
      super(...(args.length ? args : [instanteISO]));
    }
    static now() {
      return new Original(instanteISO).getTime();
    }
  };

  mock.module("@db", () => ({
    default: {
      botConfig: {
        findUnique: async () => (config === null ? null : { businessHours: HORARIO_COMERCIAL, businessBreaks: ALMOCO, ...config }),
      },
      $queryRaw: async () => [{ timezone: fuso }],
    },
  }));
  mock.module("@/ws/hub", () => ({ connectedUserIds: () => new Set<string>() }));

  const { isWithinBusinessHours } = await import("@/presence?" + instanteISO + fuso);
  return { isWithinBusinessHours, restaurar: () => (globalThis.Date = Original) };
}

describe("isWithinBusinessHours", () => {
  const restauradores: Array<() => void> = [];
  afterEach(() => {
    restauradores.splice(0).forEach((r) => r());
    mock.restore();
    // `mock.restore()` does NOT undo `mock.module`: the database double stays in
    // place of the real module for the rest of the process. Without returning the real
    // modules here, every test file that runs after this one receives a
    // `prisma` without models and fails with "undefined is not an object".
    mock.module("@db", () => dbVerdadeiro);
    mock.module("@/ws/hub", () => hubVerdadeiro);
  });

  const cenario = async (instante: string, fuso = "America/Campo_Grande", config?: Record<string, unknown> | null) => {
    const { isWithinBusinessHours, restaurar } = await comRelogio(instante, fuso, config);
    restauradores.push(restaurar);
    return isWithinBusinessHours("quality");
  };

  it("Tuesday morning is business hours (the case that was broken)", async () => {
    // 12:21 UTC = 08:21 in Campo Grande. By server time it would fall in lunch.
    expect(await cenario("2026-08-11T12:21:00Z")).toBe(true);
  });

  it("the lunch break closes, in local time", async () => {
    // 15:30 UTC = 11:30 in Campo Grande: start of the break.
    expect(await cenario("2026-08-11T15:30:00Z")).toBe(false);
  });

  it("after business hours it closes", async () => {
    // 22:00 UTC = 18:00 in Campo Grande, past 17:30.
    expect(await cenario("2026-08-11T22:00:00Z")).toBe(false);
  });

  it("Sunday closes, even during business hours", async () => {
    expect(await cenario("2026-08-09T14:00:00Z")).toBe(false);
  });

  it("the workspace timezone is respected", async () => {
    // The same instant: 09:21 in São Paulo (open) and 08:21 in Campo Grande.
    expect(await cenario("2026-08-11T12:21:00Z", "America/Sao_Paulo")).toBe(true);
    // 14:40 UTC = 11:40 in São Paulo (lunch) but 10:40 in Campo Grande (open).
    expect(await cenario("2026-08-11T14:40:00Z", "America/Sao_Paulo")).toBe(false);
    expect(await cenario("2026-08-11T14:40:00Z", "America/Campo_Grande")).toBe(true);
  });

  it("without a registered schedule, always serves", async () => {
    expect(await cenario("2026-08-09T03:00:00Z", "America/Campo_Grande", { businessHours: [] })).toBe(true);
  });
});
