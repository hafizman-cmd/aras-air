import { Localized } from "@/components/LanguageProvider";
import { getPrivacyOperator, privacyStorageConfigured } from "@/lib/privacy-server";
import { supabaseAdmin } from "@/lib/supabase/admin";

type Counts = { opens: number; browsers: number };
type Usage = { day: Counts; week: Counts; month: Counts; hourly: Array<Counts & { hour: number }> };

const dayKey = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Kuala_Lumpur", year: "numeric", month: "2-digit", day: "2-digit",
});

export async function AdminUsage({ day }: { day?: string }) {
  const today = dayKey.format(new Date());
  const dayStart = Date.parse(`${today}T00:00:00Z`);
  const days = Array.from({ length: 30 }, (_, index) => new Date(dayStart - index * 86_400_000).toISOString().slice(0, 10));
  const selectedDay = day && days.includes(day) ? day : today;

  if (!privacyStorageConfigured()) return <p className="admin-card"><Localized message="Usage analytics is unavailable." /></p>;

  let usage: Usage;
  try {
    usage = await supabaseAdmin<Usage>("rpc/get_app_usage", { body: { p_day: selectedDay } });
  } catch {
    return <p className="admin-card" role="alert"><Localized message="Could not load usage analytics." /></p>;
  }

  const byHour = new Map(usage.hourly.map((bucket) => [bucket.hour, bucket]));
  const maxOpens = Math.max(1, ...usage.hourly.map((bucket) => bucket.opens));
  const totals = [
    { title: "Selected day", ...usage.day },
    { title: "Last 7 days", ...usage.week },
    { title: "Last 30 days", ...usage.month },
  ] as const;

  return (
    <div className="panel-stack">
      {!getPrivacyOperator() && <p className="admin-notice"><Localized message="New analytics collection is off." /></p>}
      <p className="report-secondary"><Localized message="Online map opens from opted-in browsers. A browser can appear in multiple hours and counts once per reporting period." /></p>
      <form action="/admin" className="usage-date flex flex-wrap items-end gap-2">
        <input type="hidden" name="tab" value="usage" />
        <label className="grid gap-1"><Localized message="Date (Malaysia time)" />
          <input type="date" name="day" min={days[days.length - 1]} max={today} defaultValue={selectedDay} required />
        </label>
        <button className="action"><Localized message="Show date" /></button>
      </form>
      <div className="usage-totals">
        {totals.map(({ title, opens, browsers }) => (
          <section className="admin-card panel-stack" key={title}>
            <h2 className="font-semibold"><Localized message={title} /></h2>
            <dl className="usage-summary">
              <div><dt><Localized message="App opens" /></dt><dd>{opens.toLocaleString("en-MY")}</dd></div>
              <div><dt><Localized message="Unique browsers" /></dt><dd>{browsers.toLocaleString("en-MY")}</dd></div>
            </dl>
          </section>
        ))}
      </div>
      <section className="admin-card panel-stack" aria-labelledby="hourly-usage">
        <h2 className="font-semibold" id="hourly-usage"><Localized message="Hourly app opens (Malaysia time)" /></h2>
        <table className="usage-hours">
          <thead><tr><th scope="col"><Localized message="Hour" /></th><th scope="col"><Localized message="App opens" /></th><th scope="col"><Localized message="Unique browsers" /></th></tr></thead>
          <tbody>
            {Array.from({ length: 24 }, (_, hour) => {
              const { opens, browsers } = byHour.get(hour) ?? { opens: 0, browsers: 0 };
              return (
                <tr key={hour}>
                  <th scope="row">{String(hour).padStart(2, "0")}:00</th>
                  <td><span className="usage-bar" aria-hidden="true" style={{ width: `${Math.round(opens * 85 / maxOpens)}%` }} />{opens.toLocaleString("en-MY")}</td>
                  <td>{browsers.toLocaleString("en-MY")}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}
