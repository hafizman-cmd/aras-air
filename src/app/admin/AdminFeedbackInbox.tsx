import { ChevronDown, Search } from "lucide-react";
import Link from "next/link";
import { Localized } from "@/components/LanguageProvider";
import { feedbackCategories, feedbackIssues, feedbackKinds, feedbackScreens, feedbackStatuses, FEEDBACK_PAGE_SIZE, type FeedbackFilters } from "@/lib/feedback";
import { languageTag, translate, type Language, type Message } from "@/lib/language";
import { getRepository } from "@/lib/repo";
import { FeedbackFilterFields } from "./AdminFilterControls";
import { FeedbackReviewForm } from "./FeedbackReviewForm";

export type FeedbackSearchParams = Partial<Record<"kind" | "category" | "screen" | "status" | "q" | "from" | "to" | "page", string>>;

const selectors = [
  { name: "kind", label: "Feedback type", options: feedbackKinds },
  { name: "category", label: "Feedback category", options: feedbackCategories },
  { name: "screen", label: "App screen", options: feedbackScreens },
  { name: "status", label: "Feedback status", options: feedbackStatuses },
] as const satisfies readonly { name: keyof FeedbackSearchParams; label: Message; options: Record<string, Message> }[];

function option<Options extends Record<string, string>>(options: Options, value: string | undefined) {
  return typeof value === "string" && Object.hasOwn(options, value) ? value as keyof Options : null;
}

function dateFilter(value: string | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value || value < "0001-01-02") return null;
  return { value, time: Date.parse(`${value}T00:00:00+08:00`) };
}

function inboxHref(filters: FeedbackSearchParams) {
  const search = new URLSearchParams({ tab: "feedback" });
  for (const [key, value] of Object.entries(filters)) {
    if (value) search.set(key, value);
  }
  return `/admin?${search}`;
}

export async function AdminFeedbackInbox({ params, language }: { params: FeedbackSearchParams; language: Language }) {
  const from = dateFilter(params.from);
  const to = dateFilter(params.to);
  const page = /^\d{1,8}$/.test(params.page ?? "") ? Math.max(1, Number(params.page)) : 1;
  const filters: FeedbackFilters = {
    kind: option(feedbackKinds, params.kind),
    category: option(feedbackCategories, params.category),
    screen: option(feedbackScreens, params.screen),
    status: option(feedbackStatuses, params.status),
    query: typeof params.q === "string" ? params.q.replaceAll("\0", "").trim().slice(0, 120) : "",
    start: from ? new Date(from.time).toISOString() : null,
    end: to ? new Date(to.time + 86_400_000).toISOString() : null,
    page,
  };
  const dates = { from: from?.value, to: to?.value };
  const selected = { ...dates, kind: filters.kind ?? undefined, category: filters.category ?? undefined,
    screen: filters.screen ?? undefined, status: filters.status ?? undefined, q: filters.query };
  const invalidRange = !!(from && to && to.time < from.time);
  const activeFilterCount = [...selectors.map(({ name }) => selected[name]), dates.from, dates.to].filter(Boolean).length;
  const data = invalidRange ? null : await getRepository().listFeedback(filters).catch((error: unknown) => {
    console.error("Unable to load app feedback", error);
    return null;
  });
  const dateFormat = new Intl.DateTimeFormat(languageTag[language], {
    dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kuala_Lumpur",
  });

  return (
    <section className="feedback-inbox panel-stack" aria-labelledby="feedback-inbox-title">
      <h2 id="feedback-inbox-title"><Localized message="Feedback inbox" /></h2>
      <form key={inboxHref(selected)} action="/admin" method="get" className="admin-card feedback-filters">
        <input type="hidden" name="tab" value="feedback" />
        <label className="feedback-search">
          <span className="field-label"><Localized message="Search feedback" /></span>
          <span className="admin-zone-search block">
            <Search size={16} aria-hidden="true" />
            <input type="search" className="field" name="q" defaultValue={filters.query} maxLength={120} />
          </span>
        </label>
        <FeedbackFilterFields activeCount={activeFilterCount} initiallyExpanded={invalidRange}>
          {selectors.map(({ name, label, options }) => (
            <label key={name}>
              <span className="field-label"><Localized message={label} /></span>
              <select className="field" name={name} defaultValue={selected[name] ?? ""}>
                <option value=""><Localized message="All" /></option>
                {Object.entries(options).map(([value, message]) => <option key={value} value={value}><Localized message={message} /></option>)}
              </select>
            </label>
          ))}
          <label><span className="field-label"><Localized message="From date (MYT)" /></span><input className="field" type="date" name="from" defaultValue={dates.from} /></label>
          <label><span className="field-label"><Localized message="Through date (MYT)" /></span><input className="field" type="date" name="to" defaultValue={dates.to} /></label>
        </FeedbackFilterFields>
        <div className="feedback-filter-actions">
          <button type="submit" className="action action-primary"><Localized message="Apply filters" /></button>
          <Link href="/admin?tab=feedback" className="action action-quiet" prefetch={false}><Localized message="Clear filters" /></Link>
        </div>
      </form>
      {!data ? <p className="report-warning" role="alert"><Localized message={invalidRange ? "The end date must be on or after the start date." : "The feedback inbox is unavailable. Refresh to try again."} /></p> : (
        <>
          {(data.categories.length > 0 || data.screens.length > 0) && (
            <section className="admin-card feedback-summary" aria-labelledby="feedback-summary-title">
              <h3 id="feedback-summary-title"><Localized message="Most reported problems" /></h3>
              <p className="report-secondary"><Localized message="Counts use the selected dates. Choose a count to see the matching problems." /></p>
              <div className="feedback-summary-columns">
                <div>
                  <h4><Localized message="By category" /></h4>
                  <ul>{data.categories.map(({ value, count }) => (
                    <li key={value}><Link href={inboxHref({ ...dates, kind: "problem", category: value })} prefetch={false}>
                      <Localized message={feedbackCategories[value]} /> <span className="admin-count">{count}</span>
                    </Link></li>
                  ))}</ul>
                </div>
                <div>
                  <h4><Localized message="By screen" /></h4>
                  <ul>{data.screens.map(({ value, count }) => (
                    <li key={value}><Link href={inboxHref({ ...dates, kind: "problem", screen: value })} prefetch={false}>
                      <Localized message={feedbackScreens[value]} /> <span className="admin-count">{count}</span>
                    </Link></li>
                  ))}</ul>
                </div>
              </div>
            </section>
          )}
          <section className="admin-card feedback-results" aria-labelledby="feedback-results-title">
            <div className="admin-section-title">
              <h3 id="feedback-results-title"><Localized message="Submissions" /></h3>
              <span className="admin-count"><Localized message="{0} matching" values={[data.total]} /></span>
            </div>
            {data.entries.length === 0 && <p className="report-secondary"><Localized message={data.total > 0 ? "No feedback on this page." : "No feedback matches these filters."} /></p>}
            {data.entries.map((entry) => (
              <details key={entry.id} className="feedback-row">
                <summary>
                  <span className="feedback-row-text">
                    <strong><Localized message={entry.category ? feedbackCategories[entry.category] : feedbackKinds[entry.kind]} />
                      {entry.issue && <> · <Localized message={feedbackIssues[entry.issue]} /></>}
                    </strong>
                    <span className="report-secondary"><Localized message={feedbackKinds[entry.kind]} /> · <Localized message={feedbackScreens[entry.screen]} /></span>
                    {entry.message && <span className="feedback-preview report-secondary" dir="auto">{entry.message}</span>}
                  </span>
                  <span className="feedback-row-meta">
                    <time className="report-meta" dateTime={entry.createdAt}>{dateFormat.format(new Date(entry.createdAt))} MYT</time>
                    <span className="admin-count" data-feedback-status={entry.status}><Localized message={feedbackStatuses[entry.status]} /></span>
                  </span>
                  <ChevronDown size={17} aria-hidden="true" />
                </summary>
                <div className="feedback-details">
                  <p className="feedback-message" dir="auto">{entry.message || <Localized message="No written details provided." />}</p>
                  <FeedbackReviewForm key={entry.version} entry={entry} />
                </div>
              </details>
            ))}
            {(page > 1 || page * FEEDBACK_PAGE_SIZE < data.total) && (
              <nav className="feedback-pages" aria-label={translate(language, "Feedback pages")}>
                {page > 1 && <Link className="action" href={inboxHref({ ...selected, page: String(page - 1) })} prefetch={false}><Localized message="Previous" /></Link>}
                <span className="report-secondary"><Localized message="Page {0}" values={[page]} /></span>
                {page * FEEDBACK_PAGE_SIZE < data.total && <Link className="action" href={inboxHref({ ...selected, page: String(page + 1) })} prefetch={false}><Localized message="Next" /></Link>}
              </nav>
            )}
          </section>
        </>
      )}
    </section>
  );
}
