"use client";

import { CheckCircle2, MessageSquare, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { categoriesByKind, feedbackCategories, feedbackIssues, feedbackKinds, feedbackScreens, FEEDBACK_MESSAGE_LIMIT, type FeedbackCategory, type FeedbackIssue, type FeedbackKind, type FeedbackScreen } from "@/lib/feedback";
import type { Message } from "@/lib/language";
import { useLanguage } from "./LanguageProvider";

function makeSubmissionId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function FeedbackDialog({ screen, isOnline }: { screen: FeedbackScreen; isOnline: boolean }) {
  const { t } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const successTitle = useRef<HTMLHeadingElement>(null);
  const lastAttempt = useRef<{ content: string; id: string } | null>(null);
  const [capturedScreen, setCapturedScreen] = useState(screen);
  const [kind, setKind] = useState<FeedbackKind | null>(null);
  const [category, setCategory] = useState<FeedbackCategory | null>(null);
  const [issue, setIssue] = useState<FeedbackIssue | null>(null);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<Message | null>(null);
  const canSend = kind === "other" ? message.trim().length > 0 : kind !== null && category !== null;

  useEffect(() => {
    if (saved && dialog.current?.open) successTitle.current?.focus();
  }, [saved]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || !canSend || !isOnline) return;
    setSending(true);
    setError(null);

    try {
      const payload = { kind, category, issue, screen: capturedScreen, message: message.trim() };
      const content = JSON.stringify(payload);
      const id = lastAttempt.current?.content === content ? lastAttempt.current.id : makeSubmissionId();
      lastAttempt.current = { content, id };
      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, id }),
        signal: AbortSignal.timeout(15_000),
      });
      if (response.ok) {
        setSaved(true);
      } else {
        setError(response.status === 429 ? "Too much feedback was sent recently. Try again in a minute."
          : "Could not send feedback. Try again.");
      }
    } catch {
      setError("Could not send feedback. Try again.");
    } finally {
      setSending(false);
    }
  }

  function finish() {
    if (!saved) return;
    setSaved(false);
    setKind(null);
    setCategory(null);
    setIssue(null);
    setMessage("");
    lastAttempt.current = null;
  }

  return (
    <>
      <button type="button" className="action action-quiet feedback-trigger" aria-label={t("Feedback")} title={t("Feedback")} aria-haspopup="dialog" onClick={() => {
        if (!kind && !sending && !saved) setCapturedScreen(screen);
        dialog.current?.showModal();
      }}>
        <MessageSquare size={18} aria-hidden="true" /> <span>{t("Feedback")}</span>
      </button>
      <dialog ref={dialog} className="feedback-dialog aras-scroll" aria-labelledby="feedback-title" onClose={finish}>
        <div className="feedback-heading">
          {saved ? (
            <h2 id="feedback-title" tabIndex={-1} ref={successTitle}><CheckCircle2 size={22} aria-hidden="true" /> {t("Feedback sent")}</h2>
          ) : <h2 id="feedback-title">{t("Give app feedback")}</h2>}
          <button type="button" className="action action-quiet icon-action" aria-label={t("Close")} onClick={() => dialog.current?.close()}>
            <X size={19} aria-hidden="true" />
          </button>
        </div>
        {saved ? (
          <div className="panel-stack">
            <p className="report-secondary">{t("Thanks for sharing your feedback.")}</p>
            <button type="button" className="action action-primary justify-self-end" onClick={() => dialog.current?.close()}>{t("Done")}</button>
          </div>
        ) : (
          <form className="feedback-form" onSubmit={submit}>
            <fieldset disabled={sending}>
              <legend>{t("What would you like to share?")}</legend>
              <div className="feedback-choices">
                {(Object.keys(feedbackKinds) as FeedbackKind[]).map((value) => (
                  <label key={value}>
                    <input type="radio" name="feedback-kind" checked={kind === value} onChange={() => {
                      setKind(value);
                      setCategory(null);
                      setIssue(null);
                    }} />
                    {t(feedbackKinds[value])}
                  </label>
                ))}
              </div>
            </fieldset>
            {kind && kind !== "other" && (
              <fieldset disabled={sending}>
                <legend>{t("What was it about?")}</legend>
                <div className="feedback-choices">
                  {categoriesByKind[kind].map((value) => (
                    <label key={value}>
                      <input type="radio" name="feedback-category" checked={category === value} onChange={() => {
                        setCategory(value);
                        setIssue(null);
                      }} />
                      {t(feedbackCategories[value])}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {category === "broken" && (
              <fieldset disabled={sending}>
                <legend>{t("What happened? (optional)")}</legend>
                <div className="feedback-choices">
                  {(Object.keys(feedbackIssues) as FeedbackIssue[]).map((value) => (
                    <label key={value}>
                      <input type="radio" name="feedback-issue" checked={issue === value} onChange={() => setIssue(value)} />
                      {t(feedbackIssues[value])}
                    </label>
                  ))}
                  <label><input type="radio" name="feedback-issue" checked={issue === null} onChange={() => setIssue(null)} />{t("Skip")}</label>
                </div>
              </fieldset>
            )}
            {kind && (
              <label>
                <span className="field-label">{t(kind === "other" ? "What would you like us to know?" : "Anything else? (optional)")}</span>
                <textarea className="field" rows={3} maxLength={FEEDBACK_MESSAGE_LIMIT} value={message}
                  placeholder={kind === "problem" ? t("What were you trying to do when it happened?") : undefined}
                  disabled={sending} required={kind === "other"} onChange={(event) => setMessage(event.target.value)} />
              </label>
            )}
            <p className="report-secondary">{t("Included with your feedback: {0} screen", t(feedbackScreens[capturedScreen]))}</p>
            {!isOnline && <p className="report-warning" role="status">{t("You’re offline. Reconnect to send feedback.")}</p>}
            {error && <p className="report-warning" role="alert">{t(error)}</p>}
            <button type="submit" className="action action-primary justify-self-end" disabled={sending || !canSend || !isOnline}>
              {t(sending ? "Sending feedback…" : "Send feedback")}
            </button>
          </form>
        )}
      </dialog>
    </>
  );
}
