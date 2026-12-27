import { Localized } from "@/components/LanguageProvider";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { ThemeToggle } from "@/components/ThemeToggle";
import { ArrowLeft, ArrowRight, CheckCircle2, ClipboardList, Layers, List, MessageSquare, Plus, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { adminIsConfigured, hasAdminSession } from "@/lib/admin-session";
import { translate, type Language, type Message } from "@/lib/language";
import { getRepository } from "@/lib/repo";
import { SupabaseRepository } from "@/lib/repo/supabase-adapter";
import { buildSeedData } from "@/lib/seed";
import { getServerLanguage } from "@/lib/server-language";
import { formatMytStamp, getEffectiveStatus } from "@/lib/time";
import { AdminSignIn, AdminZoneEditor } from "./AdminControls";
import { AdminFeedbackInbox, type FeedbackSearchParams } from "./AdminFeedbackInbox";
import { AdminReportList } from "./AdminReportList";
import { AdminReports } from "./AdminReports";
import { AdminZoneManagement } from "./AdminZoneManagement";
import { signOutAdmin } from "./actions";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  return { title: translate(await getServerLanguage(), "Admin"), robots: { index: false, follow: false } };
}

function AdminHeader({ title }: { title: Message }) {
  return (
    <header className="admin-header">
      <div>
        <p className="admin-brand"><ShieldCheck size={18} aria-hidden="true" /> Aras Air</p>
        <h1><Localized message={title} /></h1>
      </div>
      <div className="admin-actions">
        <LanguageSwitch />
        <ThemeToggle />
        <Link href="/" className="action" prefetch={false}><Localized message="Public map" /> <ArrowRight size={16} aria-hidden="true" /></Link>
        <form action={signOutAdmin}><button type="submit" className="action"><Localized message="Sign out" /></button></form>
      </div>
    </header>
  );
}

function AdminNavigation({ current, language, reviewCount = 0, newFeedback }: {
  current: "zones" | "review" | "reports" | "feedback";
  language: Language;
  reviewCount?: number;
  newFeedback: number;
}) {
  return (
    <div className="admin-navigation">
      <nav className="admin-tabs" aria-label={translate(language, "Admin")}>
        <Link href="/admin" aria-current={current === "zones" ? "page" : undefined} prefetch={false}>
          <Layers size={17} aria-hidden="true" /> <span><Localized message="Zones" /></span>
        </Link>
        <Link href="/admin?tab=review" aria-current={current === "review" ? "page" : undefined} prefetch={false}>
          <ClipboardList size={17} aria-hidden="true" /> <span><Localized message="Review" /></span>
          {reviewCount > 0 && <span className="admin-count">{reviewCount}</span>}
        </Link>
        <Link href="/admin?tab=reports" aria-current={current === "reports" ? "page" : undefined} prefetch={false}>
          <List size={17} aria-hidden="true" /> <span><Localized message="Reports" /></span>
        </Link>
        <Link href="/admin?tab=feedback" aria-current={current === "feedback" ? "page" : undefined} prefetch={false}>
          <MessageSquare size={17} aria-hidden="true" /> <span><Localized message="Feedback" /></span>
          {newFeedback > 0 && <span className="admin-count"><Localized message="{0} new" values={[newFeedback]} /></span>}
        </Link>
      </nav>
      {(current === "zones" || current === "review") && (
        <Link href="/admin?new=1" className="action action-primary" prefetch={false}>
          <Plus size={17} aria-hidden="true" /> <Localized message="New zone" />
        </Link>
      )}
    </div>
  );
}

export default async function AdminPage({ searchParams }: {
  searchParams: Promise<FeedbackSearchParams & { suggestion?: string; report?: string; new?: string; tab?: string; zone?: string; edit?: string; updated?: string; published?: string; assigned?: string }>;
}) {
  if (!await hasAdminSession()) {
    return (
      <main className="admin-login">
        <div className="flex items-center justify-between gap-2">
          <Link href="/" className="action action-quiet"><ArrowLeft size={16} aria-hidden="true" /> <Localized message="Public map" /></Link>
          <div className="flex items-center gap-2">
            <LanguageSwitch />
            <ThemeToggle />
          </div>
        </div>
        <div>
          <ShieldCheck size={25} aria-hidden="true" />
          <h1><Localized message="Aras Air admin" /></h1>
          <p className="report-secondary"><Localized message="Sign in to manage reporting zones and review feedback." /></p>
        </div>
        {adminIsConfigured() ? <AdminSignIn /> : <p className="utility-card"><Localized message="Admin sign-in is unavailable. Contact the site operator." /></p>}
      </main>
    );
  }

  const params = await searchParams;
  const language = await getServerLanguage();
  const repo = getRepository();
  const newFeedbackCount = repo.countNewFeedback().catch((error: unknown) => {
    console.error("Unable to count new app feedback", error);
    return 0;
  });
  if (params.tab === "feedback") {
    return (
      <main className="admin-page">
        <AdminHeader title="App feedback" />
        <AdminNavigation current="feedback" language={language} newFeedback={await newFeedbackCount} />
        <AdminFeedbackInbox params={params} language={language} />
      </main>
    );
  }

  const canManageZones = repo instanceof SupabaseRepository;
  const nowMs = Date.now();
  if (params.tab === "reports") {
    const [zones, reports, newFeedback] = await Promise.all([
      canManageZones ? repo.listAdminZones() : repo.listZones(),
      repo.listAdminReports({ includeRecentlyExpiredAt: nowMs }),
      newFeedbackCount,
    ]);
    return (
      <main className="admin-page">
        <AdminHeader title="Reports" />
        <AdminNavigation current="reports" language={language} newFeedback={newFeedback} />
        <AdminReports reports={reports} zones={zones} nowMs={nowMs} language={language} status={params.status} />
      </main>
    );
  }

  const [zoneDirectory, suggestions, adminReports, newFeedback] = await Promise.all([
    canManageZones ? repo.listAdminZones() : repo.listZones().then((zones) =>
      zones.map((zone) => ({ ...zone, isPublished: true, pinCount: 0 }))),
    repo.listZoneSuggestions(),
    repo.listAdminReports(),
    newFeedbackCount,
  ]);
  const zones = zoneDirectory.filter((zone) => zone.isPublished);
  const pins = adminReports.filter((pin) => !pin.adminRemoved);
  const reportsById = new Map(pins.map((pin) => [pin.id, pin]));
  const pending = suggestions.filter((suggestion) => !suggestion.review);
  const reviewed = suggestions.filter((suggestion) => suggestion.review)
    .sort((a, b) => (b.review?.reviewedAt ?? "").localeCompare(a.review?.reviewedAt ?? ""));
  const editing = pending.find((suggestion) => suggestion.id === params.suggestion);
  const unzoned = pins.filter((pin) => pin.zoneSlug === null);
  const outsideReports = adminReports.filter((pin) => pin.zoneSlug === null);
  const sourceReport = !editing ? unzoned.find((pin) => pin.id === params.report) : undefined;
  const supportingReports = sourceReport ? unzoned : (editing?.reportIds ?? []).flatMap((id) => reportsById.get(id) ?? []);
  const editZone = canManageZones ? zoneDirectory.find((zone) => zone.id === params.edit) : undefined;
  const editorOpen = !!(editZone || editing || sourceReport || params.new === "1");
  const reviewing = params.tab === "review" || !!(params.suggestion || params.report);
  const selectedZone = !reviewing ? zoneDirectory.find((zone) => zone.id === params.zone) : undefined;
  const baseZone = zones[0] ?? buildSeedData().zones[0];
  const published = zones.find((zone) => zone.slug === params.published);
  const publishedReview = reviewed.find((item) => item.review?.status === "published" && item.review.zoneSlug === published?.slug)?.review;
  const manualCount = params.assigned && /^\d{1,3}$/.test(params.assigned) ? Number(params.assigned) : 0;
  const assignedCount = publishedReview?.status === "published" ? publishedReview.assignedCount : manualCount;
  const reportedWarnings = pins.filter((pin) => getEffectiveStatus(pin, nowMs) === "active" &&
    (pin.clearedCount > 0 || (pin.flagCount ?? 0) > 0));
  const reviewCount = pending.length + unzoned.filter((report) => getEffectiveStatus(report, nowMs) === "active").length +
    reportedWarnings.filter((pin) => pin.zoneSlug !== null).length;
  const reportCounts = new Map<string, number>();
  for (const report of adminReports) {
    if (report.zoneSlug !== null) reportCounts.set(report.zoneSlug, (reportCounts.get(report.zoneSlug) ?? 0) + 1);
  }

  return (
    <main className="admin-page">
      <AdminHeader title="Zone administration" />

      {published && (
        <div className="admin-published" role="status">
          <CheckCircle2 size={19} aria-hidden="true" />
          <span>
            <strong><Localized message="{0} published." values={[published.name]} /></strong>{" "}
            {assignedCount > 0 && <Localized message={assignedCount === 1 ? "{0} supporting report assigned." : "{0} supporting reports assigned."} values={[assignedCount]} />}
          </span>
          <Link href={`/zone/${published.slug}`} className="action"><Localized message="Open zone" /> <ArrowRight size={15} aria-hidden="true" /></Link>
        </div>
      )}

      {editorOpen ? (
        <section className="admin-editor" aria-labelledby="zone-editor-title">
          <Link href={editZone ? `/admin?zone=${encodeURIComponent(editZone.id)}` : reviewing ? "/admin?tab=review" : "/admin"} className="action action-quiet justify-self-start" prefetch={false}>
            <ArrowLeft size={16} aria-hidden="true" /> <Localized message={editZone ? "Back to zone" : reviewing ? "Back to review" : "Back to zones"} />
          </Link>
          <div>
            <h2 id="zone-editor-title"><Localized message={editZone ? "Edit zone details" : editing ? "Review suggestion" : sourceReport ? "New zone from report" : "New zone"} /></h2>
            {sourceReport && <p className="report-secondary"><Localized message="Starting from {0}." values={[sourceReport.streetName]} /></p>}
          </div>
          <AdminZoneEditor key={editZone?.id ?? editing?.id ?? sourceReport?.id ?? "manual"} zones={zones} baseZone={baseZone} editZone={editZone} suggestion={editing} sourceReport={sourceReport ? { id: sourceReport.id, lat: sourceReport.lat, lng: sourceReport.lng, mode: sourceReport.mode } : undefined} reports={supportingReports} nowMs={nowMs} />
        </section>
      ) : (
        <>
          <AdminNavigation current={reviewing ? "review" : "zones"} language={language} reviewCount={reviewCount} newFeedback={newFeedback} />
          {(params.suggestion || params.report || (params.edit && !editZone) || (params.zone && !selectedZone)) && (
            <p className="admin-notice" role="status">
              <Localized message={params.suggestion ? "This suggestion is no longer awaiting review."
                : params.report ? "This report is no longer available outside a zone." : "This zone is no longer available."} />
            </p>
          )}
          {reviewing ? (
            <div className="admin-review-grid">
              {reportedWarnings.length > 0 && (
                <section className="admin-card panel-stack" aria-labelledby="reported-warnings">
                  <h2 id="reported-warnings"><Localized message="Warnings with clear votes or flags" /></h2>
                  <AdminReportList reports={reportedWarnings} nowMs={nowMs} />
                </section>
              )}
              <section className="admin-card panel-stack" aria-labelledby="zone-suggestions">
                <div className="admin-section-title">
                  <h2 id="zone-suggestions"><Localized message="Zone suggestions" /></h2>
                  <span className="admin-count"><Localized message="{0} pending" values={[pending.length]} /></span>
                </div>
                <p className="report-secondary"><Localized message="Automatic suggestions need qualifying reports from three distinct reporting clients within 1 km in 24 hours." /></p>
                {pending.length === 0 ? <p className="report-secondary"><Localized message="No suggestions are waiting for review." /></p> : (
                  <ul className="zone-directory">
                    {pending.map((suggestion) => {
                      const report = suggestion.reportIds.map((id) => reportsById.get(id)).find(Boolean);
                      return (
                        <li key={suggestion.id} className="admin-suggestion-row">
                          <Link href={`/admin?suggestion=${encodeURIComponent(suggestion.id)}`} className="zone-entry" prefetch={false}>
                            <span className="min-w-0">
                              <strong>{report?.streetName ?? <Localized message="Suggested reporting area" />}</strong>
                              <small><Localized message="{0} supporting reports · {1}" values={[suggestion.reportIds.length, formatMytStamp(suggestion.updatedAt)]} /></small>
                            </span>
                            <ArrowRight size={16} aria-hidden="true" className="shrink-0" />
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {reviewed.length > 0 && (
                  <details className="report-options">
                    <summary><Localized message="Recent reviews" /></summary>
                    <ul className="admin-history mt-2">
                      {reviewed.slice(0, 10).map((item) => {
                        const slug = item.review?.status === "published" ? item.review.zoneSlug : null;
                        const name = slug ? zones.find((zone) => zone.slug === slug)?.name ?? slug
                          : reportsById.get(item.reportIds[0])?.streetName ?? <Localized message="Suggested reporting area" />;
                        return (
                          <li key={item.id}>
                            {slug ? <Link href={`/zone/${slug}`}>{name}</Link> : <span>{name}</span>}
                            <small>{slug ? <Localized message="Published" /> : <Localized message="Dismissed" />}</small>
                          </li>
                        );
                      })}
                    </ul>
                  </details>
                )}
              </section>
              <section className="admin-card panel-stack" aria-labelledby="unzoned-reports">
                <div className="admin-section-title">
                  <h2 id="unzoned-reports"><Localized message="Reports outside zones" /></h2>
                  <span className="admin-count"><Localized message="{0} total" values={[outsideReports.length]} /></span>
                </div>
                {outsideReports.length === 0 ? <p className="report-secondary"><Localized message="There are no unassigned reports." /></p> : (
                  <>
                    {unzoned.length > 0 && <p className="report-secondary"><Localized message="Start a zone from any report, then choose which nearby active reports to include." /></p>}
                    <AdminReportList reports={outsideReports} nowMs={nowMs} outsideZones />
                  </>
                )}
              </section>
            </div>
          ) : (
            <AdminZoneManagement zones={zoneDirectory} reportCounts={Object.fromEntries(reportCounts)}
              selectedZoneId={selectedZone?.id} updated={!!selectedZone && params.updated === selectedZone.id}
              reports={selectedZone ? adminReports.filter((report) => report.zoneSlug === selectedZone.slug) : []}
              nowMs={nowMs} canManageZones={canManageZones} />
          )}
        </>
      )}
    </main>
  );
}
