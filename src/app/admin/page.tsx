import { Localized } from "@/components/LanguageProvider";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { ArrowLeft, ArrowRight, CheckCircle2, Plus, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { adminIsConfigured, hasAdminSession } from "@/lib/admin-session";
import { translate } from "@/lib/language";
import { getRepository } from "@/lib/repo";
import { SupabaseRepository } from "@/lib/repo/supabase-adapter";
import { buildSeedData } from "@/lib/seed";
import { getServerLanguage } from "@/lib/server-language";
import { formatMytStamp } from "@/lib/time";
import { AdminSignIn, AdminZoneEditor } from "./AdminControls";
import { AdminZoneManagement } from "./AdminZoneManagement";
import { signOutAdmin } from "./actions";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  return { title: translate(await getServerLanguage(), "Admin"), robots: { index: false, follow: false } };
}

export default async function AdminPage({ searchParams }: {
  searchParams: Promise<{ suggestion?: string; report?: string; new?: string; published?: string; assigned?: string }>;
}) {
  if (!await hasAdminSession()) {
    return (
      <main className="admin-login">
        <div className="flex items-center justify-between gap-2">
          <Link href="/" className="action action-quiet"><ArrowLeft size={16} aria-hidden="true" /> <Localized message="Public map" /></Link>
          <LanguageSwitch />
        </div>
        <div>
          <ShieldCheck size={25} aria-hidden="true" />
          <h1><Localized message="Aras Air admin" /></h1>
          <p className="report-secondary"><Localized message="Sign in to review suggestions and publish reporting zones." /></p>
        </div>
        {adminIsConfigured() ? <AdminSignIn /> : <p className="utility-card"><Localized message="Admin sign-in is unavailable. Contact the site operator." /></p>}
      </main>
    );
  }

  const params = await searchParams;
  const repo = getRepository();
  const [zones, suggestions, pins, managedZones] = await Promise.all([
    repo.listZones(), repo.listZoneSuggestions(), repo.listPins(),
    repo instanceof SupabaseRepository ? repo.listAdminZones() : null,
  ]);
  const reportsById = new Map(pins.map((pin) => [pin.id, pin]));
  const pending = suggestions.filter((suggestion) => !suggestion.review);
  const reviewed = suggestions.filter((suggestion) => suggestion.review)
    .sort((a, b) => (b.review?.reviewedAt ?? "").localeCompare(a.review?.reviewedAt ?? ""));
  const editing = pending.find((suggestion) => suggestion.id === params.suggestion);
  const unzoned = pins.filter((pin) => pin.zoneSlug === null);
  const sourceReport = !editing ? unzoned.find((pin) => pin.id === params.report) : undefined;
  const supportingReports = sourceReport ? unzoned : (editing?.reportIds ?? []).flatMap((id) => reportsById.get(id) ?? []);
  const reports = supportingReports.map((report) => ({ ...report, photoDataUrl: null, idempotencyKey: "" }));
  const editorOpen = !!(editing || sourceReport || params.new === "1");
  const baseZone = zones[0] ?? buildSeedData().zones[0];
  const published = zones.find((zone) => zone.slug === params.published);
  const publishedReview = reviewed.find((item) => item.review?.status === "published" && item.review.zoneSlug === published?.slug)?.review;
  const manualCount = params.assigned && /^\d{1,3}$/.test(params.assigned) ? Number(params.assigned) : 0;
  const assignedCount = publishedReview?.status === "published" ? publishedReview.assignedCount : manualCount;

  return (
    <main className="admin-page">
      <header className="admin-header">
        <div>
          <p className="admin-brand"><ShieldCheck size={18} aria-hidden="true" /> Aras Air</p>
          <h1><Localized message="Zone administration" /></h1>
        </div>
        <div className="admin-actions">
          <LanguageSwitch />
          <Link href="/" className="action" prefetch={false}><Localized message="Public map" /> <ArrowRight size={16} aria-hidden="true" /></Link>
          <form action={signOutAdmin}><button type="submit" className="action"><Localized message="Sign out" /></button></form>
        </div>
      </header>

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

      <div className="admin-workspace">
        <div className="panel-stack">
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
                    <Link href={`/admin?suggestion=${encodeURIComponent(suggestion.id)}`} className="zone-entry" aria-current={editing?.id === suggestion.id ? "page" : undefined} prefetch={false}>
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
            <span className="admin-count"><Localized message="{0} total" values={[unzoned.length]} /></span>
          </div>
          {unzoned.length === 0 ? <p className="report-secondary"><Localized message="There are no unassigned reports." /></p> : (
            <>
              <p className="report-secondary"><Localized message="Start a zone from any report, then choose which nearby active reports to include." /></p>
              <ul className="zone-directory admin-report-directory">
                {unzoned.map((pin) => (
                  <li key={pin.id} className="admin-suggestion-row">
                    <Link href={`/admin?report=${encodeURIComponent(pin.id)}#zone-editor-title`} className="zone-entry" aria-current={sourceReport?.id === pin.id ? "page" : undefined} prefetch={false}>
                      <span className="min-w-0"><strong>{pin.streetName}</strong><small>{pin.status === "active" ? <Localized message="Active" /> : pin.status === "expired" ? <Localized message="Expired" /> : <Localized message="Cleared" />} · {formatMytStamp(pin.createdAt)}</small></span>
                      <span className="admin-count shrink-0"><Localized message="Start zone" /></span>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
        </div>

        <section className="admin-card panel-stack" aria-labelledby="zone-editor-title">
          <div className="admin-section-title">
            <h2 id="zone-editor-title">{editing ? <Localized message="Review suggestion" /> : sourceReport ? <Localized message="New zone from report" /> : params.new === "1" ? <Localized message="New zone" /> : <Localized message="Zone publishing" />}</h2>
            {editorOpen ? <Link href="/admin" className="action"><Localized message="Close editor" /></Link> : (
              <Link href="/admin?new=1" className="action action-primary"><Plus size={17} aria-hidden="true" /> <Localized message="New zone" /></Link>
            )}
          </div>
          {sourceReport && <p className="report-secondary"><Localized message="Starting from {0}." values={[sourceReport.streetName]} /></p>}
          {editorOpen ? (
            <AdminZoneEditor key={editing?.id ?? sourceReport?.id ?? "manual"} zones={zones} baseZone={baseZone} suggestion={editing} sourceReport={sourceReport ? { id: sourceReport.id, lat: sourceReport.lat, lng: sourceReport.lng, mode: sourceReport.mode } : undefined} reports={reports} nowMs={Date.now()} />
          ) : (
            <p className="report-secondary">{params.suggestion ? <Localized message="This suggestion is no longer awaiting review." />
              : params.report ? <Localized message="This report is no longer available outside a zone." />
                : <Localized message="Start from a report, review a suggestion, or create a zone manually." />}</p>
          )}
        </section>
      </div>
      {managedZones && <AdminZoneManagement zones={managedZones} />}
    </main>
  );
}
