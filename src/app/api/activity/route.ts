import { getRepository } from "@/lib/repo";
import { DAY_MS, getReportActivityWeek, WEEK_MS } from "@/lib/report-activity";

export async function GET(request: Request) {
  const nowMs = Date.now();
  const week = new URL(request.url).searchParams.get("week") ?? undefined;
  const { startMs, todayMs, isCurrentWeek } = getReportActivityWeek(week, nowMs);
  const headers = { "Cache-Control": "no-store" };

  try {
    const times = await getRepository().listReportPublicationTimes(startMs, Math.min(startMs + WEEK_MS, nowMs + 1));
    const counts = Array.from({ length: 7 }, () => 0);
    for (const time of times) {
      const day = Math.floor((Date.parse(time) - startMs) / DAY_MS);
      if (day >= 0 && day < counts.length) counts[day] += 1;
    }
    return Response.json({ startMs, todayMs, isCurrentWeek, counts }, { headers });
  } catch (error) {
    console.error("Could not load report activity", error);
    return Response.json({ error: "ACTIVITY_UNAVAILABLE" }, { status: 503, headers });
  }
}
