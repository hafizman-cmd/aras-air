import { MYT_OFFSET_MS } from "./time";

export const DAY_MS = 24 * 60 * 60 * 1000;
export const WEEK_MS = 7 * DAY_MS;

export function mytDateKey(ms: number): string {
  return new Date(ms + MYT_OFFSET_MS).toISOString().slice(0, 10);
}

export function getReportActivityWeek(requestedWeek: string | string[] | undefined, nowMs: number) {
  const today = new Date(nowMs + MYT_OFFSET_MS);
  today.setUTCHours(0, 0, 0, 0);
  const daysSinceMonday = (today.getUTCDay() + 6) % 7;
  const todayMs = today.getTime() - MYT_OFFSET_MS;
  const currentWeekMs = todayMs - daysSinceMonday * DAY_MS;
  let startMs = currentWeekMs;

  if (typeof requestedWeek === "string" && /^\d{4}-\d{2}-\d{2}$/.test(requestedWeek)) {
    const requestedMs = Date.parse(`${requestedWeek}T00:00:00+08:00`);
    if (Number.isFinite(requestedMs) && requestedMs <= currentWeekMs &&
        (currentWeekMs - requestedMs) % WEEK_MS === 0 && mytDateKey(requestedMs) === requestedWeek) {
      startMs = requestedMs;
    }
  }

  return { startMs, todayMs, isCurrentWeek: startMs === currentWeekMs };
}
