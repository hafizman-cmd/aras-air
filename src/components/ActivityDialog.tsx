"use client";

import { ChartNoAxesColumn, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { languageTag } from "@/lib/language";
import { DAY_MS, mytDateKey, WEEK_MS } from "@/lib/report-activity";
import { useLanguage } from "./LanguageProvider";

type ActivityWeek = { startMs: number; todayMs: number; isCurrentWeek: boolean; counts: number[] };

export function ActivityDialog() {
  const { language, t } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [week, setWeek] = useState("");
  const [result, setResult] = useState<ActivityWeek | "error" | null>(null);

  useEffect(() => {
    if (!open) return;
    const request = new AbortController();
    async function load() {
      try {
        const response = await fetch(week ? `/api/activity?week=${week}` : "/api/activity", { signal: request.signal });
        if (!response.ok) throw new Error("Could not load report activity");
        const data = await response.json() as ActivityWeek;
        if (!request.signal.aborted) setResult(data);
      } catch {
        if (!request.signal.aborted) setResult("error");
      }
    }
    void load();
    return () => request.abort();
  }, [open, week]);

  const rangeFormat = new Intl.DateTimeFormat(languageTag[language], {
    day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kuala_Lumpur",
  });
  const weekdayFormat = new Intl.DateTimeFormat(languageTag[language], {
    weekday: "short", timeZone: "Asia/Kuala_Lumpur",
  });
  const numberFormat = new Intl.NumberFormat(languageTag[language]);
  const data = result === "error" ? null : result;
  const total = data?.counts.reduce((sum, count) => sum + count, 0) ?? 0;
  const peak = Math.max(1, ...(data?.counts ?? []));

  function changeWeek(ms: number) {
    setWeek(mytDateKey(ms));
    setResult(null);
  }

  return (
    <>
      <button type="button" className="action header-activity" aria-label={t("Report activity")}
        title={t("Report activity")} aria-haspopup="dialog" onClick={() => {
          setWeek("");
          setResult(null);
          dialog.current?.showModal();
          setOpen(true);
        }}>
        <ChartNoAxesColumn size={18} aria-hidden="true" />
        <span>{t("Activity")}</span>
      </button>
      <dialog ref={dialog} className="app-dialog aras-scroll" aria-labelledby="activity-title" onClose={() => setOpen(false)}>
        <div className="dialog-heading">
          <h2 id="activity-title">{t("Report activity")}</h2>
          <button type="button" className="action action-quiet icon-action" aria-label={t("Close")} onClick={() => dialog.current?.close()}>
            <X size={19} aria-hidden="true" />
          </button>
        </div>
        <p className="report-secondary">{t("Malaysia · MYT")}</p>
        <div className="activity-week">
          <button type="button" className="action icon-action" aria-disabled={!data} aria-label={t("Previous week")}
            onClick={() => data && changeWeek(data.startMs - WEEK_MS)}>
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          <h3 role="status">{data ? rangeFormat.formatRange(data.startMs, data.startMs + 6 * DAY_MS)
            : t(result === "error" ? "Report activity is temporarily unavailable." : "Loading reports…")}</h3>
          <button type="button" className="action icon-action" aria-disabled={!data || data.isCurrentWeek} aria-label={t("Next week")}
            onClick={() => data && !data.isCurrentWeek && changeWeek(data.startMs + WEEK_MS)}>
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        </div>
        {data && (
          <>
            <dl className="activity-total">
              <dt>{t("Reports published")}</dt>
              <dd>{numberFormat.format(total)}</dd>
            </dl>
            <ol className="activity-chart" role="list">
              {data.counts.map((count, index) => {
                const dayMs = data.startMs + index * DAY_MS;
                const date = mytDateKey(dayMs);
                const upcoming = dayMs > data.todayMs;
                const today = dayMs === data.todayMs;
                return (
                  <li key={date} data-today={today} data-upcoming={upcoming}>
                    <time dateTime={date}>
                      {weekdayFormat.format(dayMs)}
                      {today && <span className="sr-only"> ({t("Today")})</span>}
                    </time>
                    <div className="activity-bar-slot">
                      <div className="activity-bar" data-positive={count > 0} style={{ height: `${count / peak * 100}%` }}>
                        <span className="activity-count">{upcoming ? (
                          <><span aria-hidden="true">—</span><span className="sr-only">{t("Upcoming")}</span></>
                        ) : numberFormat.format(count)}</span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
            {total === 0 && <p className="activity-message">{t("No reports were published this week.")}</p>}
          </>
        )}
      </dialog>
    </>
  );
}
