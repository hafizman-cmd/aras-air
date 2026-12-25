"use client";

import { useActionState, useState } from "react";
import { useLanguage } from "@/components/LanguageProvider";
import { feedbackStatuses, FEEDBACK_NOTE_LIMIT, type FeedbackEntry, type FeedbackStatus } from "@/lib/feedback";
import { saveFeedbackReview } from "./feedback-actions";

export function FeedbackReviewForm({ entry }: { entry: FeedbackEntry }) {
  const { t } = useLanguage();
  const [result, action, pending] = useActionState(saveFeedbackReview, null);
  const [status, setStatus] = useState(entry.status);
  const [note, setNote] = useState(entry.adminNote);
  const changed = status !== entry.status || note.trim() !== entry.adminNote;
  return (
    <form action={action} className="feedback-review-form">
      <input type="hidden" name="id" value={entry.id} />
      <input type="hidden" name="version" value={entry.version} />
      <fieldset disabled={pending} className="panel-stack">
        <label>
          <span className="field-label">{t("Feedback status")}</span>
          <select className="field" name="status" value={status} onChange={(event) => setStatus(event.target.value as FeedbackStatus)}>
            {(Object.keys(feedbackStatuses) as FeedbackStatus[]).map((value) => <option key={value} value={value}>{t(feedbackStatuses[value])}</option>)}
          </select>
        </label>
        <label>
          <span className="field-label">{t("Private admin note")}</span>
          <textarea className="field" name="adminNote" rows={3} maxLength={FEEDBACK_NOTE_LIMIT} value={note} onChange={(event) => setNote(event.target.value)} />
        </label>
        <button type="submit" className="action action-primary justify-self-start" disabled={!changed || pending}>
          {t(pending ? "Saving…" : "Save review")}
        </button>
      </fieldset>
      {result && <p className={result.saved ? "report-secondary" : "report-warning"} role={result.saved ? "status" : "alert"}>{t(result.message)}</p>}
    </form>
  );
}
