import Link from "next/link";
import { Localized } from "@/components/LanguageProvider";
import { privacyStorageConfigured } from "@/lib/privacy-server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { formatMytStamp } from "@/lib/time";
import { markPrivacyRequestReviewed } from "./privacy-actions";

type PrivacyRequest = { id: string; message: string; reply_email: string | null; created_at: string; reviewed_at: string | null };
const PAGE_SIZE = 20;

export async function AdminPrivacyInbox({ page, failed }: { page?: string; failed: boolean }) {
  const currentPage = page && /^[1-9]\d{0,5}$/.test(page) ? Number(page) : 1;
  if (!privacyStorageConfigured()) return <p className="admin-card"><Localized message="The privacy inbox is unavailable." /></p>;

  let requests: PrivacyRequest[];
  try {
    requests = await supabaseAdmin<PrivacyRequest[]>("privacy_requests", { query: {
      select: "id,message,reply_email,created_at,reviewed_at",
      order: "reviewed_at.asc.nullsfirst,created_at.desc,id.desc",
      limit: String(PAGE_SIZE + 1),
      offset: String((currentPage - 1) * PAGE_SIZE),
    } });
  } catch {
    return <p className="admin-card" role="alert"><Localized message="Could not load privacy requests." /></p>;
  }

  return (
    <section className="panel-stack" aria-labelledby="privacy-inbox-title">
      <h2 className="sr-only" id="privacy-inbox-title"><Localized message="Privacy requests" /></h2>
      {failed && <p role="alert"><Localized message="Could not update the privacy request." /></p>}
      {requests.length === 0 && <p className="admin-card"><Localized message="No privacy requests on this page." /></p>}
      <ul className="panel-stack">
        {requests.slice(0, PAGE_SIZE).map((request) => (
          <li key={request.id} className="admin-card panel-stack">
            <div className="admin-section-title">
              <time dateTime={request.created_at}>{formatMytStamp(request.created_at)}</time>
              <span className="admin-count"><Localized message={request.reviewed_at ? "Reviewed" : "Awaiting review"} /></span>
            </div>
            <p className="whitespace-pre-wrap wrap-anywhere">{request.message}</p>
            {request.reply_email && <a className="quiet-link wrap-anywhere" href={`mailto:${encodeURIComponent(request.reply_email).replace("%40", "@")}`}>{request.reply_email}</a>}
            {!request.reviewed_at && (
              <form action={markPrivacyRequestReviewed}>
                <input name="id" type="hidden" value={request.id} />
                <button type="submit" className="action"><Localized message="Mark as reviewed" /></button>
              </form>
            )}
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        {currentPage > 1 && <Link className="action" href={`/admin?tab=privacy&page=${currentPage - 1}`} prefetch={false}><Localized message="Previous" /></Link>}
        {requests.length > PAGE_SIZE && <Link className="action" href={`/admin?tab=privacy&page=${currentPage + 1}`} prefetch={false}><Localized message="Next" /></Link>}
      </div>
    </section>
  );
}
