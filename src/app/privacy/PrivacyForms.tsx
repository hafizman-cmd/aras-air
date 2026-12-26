"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLanguage } from "@/components/LanguageProvider";
import { readLocalPreference } from "@/lib/browser-storage";
import { PRIVACY_MESSAGE_LIMIT, PRIVACY_NOTICE_VERSION, USAGE_PREFERENCE_KEY } from "@/lib/privacy";

async function submitPrivacyData(path: string, body: object) {
  return fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, notice: PRIVACY_NOTICE_VERSION, agreed: true }),
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
}

export function AnalyticsPreference() {
  const { t } = useLanguage();
  const [browserId, setBrowserId] = useState<string | null>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    function readPreference() {
      setBrowserId(readLocalPreference(USAGE_PREFERENCE_KEY));
    }
    readPreference();
    window.addEventListener("storage", readPreference);
    return () => window.removeEventListener("storage", readPreference);
  }, []);

  async function allow(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setFailed(false);
    try {
      const id = readLocalPreference(USAGE_PREFERENCE_KEY) ?? crypto.randomUUID();
      const response = await submitPrivacyData("/api/usage", { kind: "consent", browserId: id });
      if (!response.ok) throw new Error();
      localStorage.setItem(USAGE_PREFERENCE_KEY, id);
      setBrowserId(id);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  function disable() {
    try {
      localStorage.removeItem(USAGE_PREFERENCE_KEY);
      setBrowserId(null);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }

  return (
    <div className="panel-stack">
      <p role="status">{browserId === undefined ? "" : t(browserId ? "Analytics is on for this browser." : "Analytics is off for this browser.")}</p>
      {browserId && (
        <>
          <details>
            <summary>{t("Analytics reference for privacy requests")}</summary>
            <p className="report-secondary">{t("Include this reference if you ask about this browser’s analytics. Keep it private otherwise.")}</p>
            <code className="wrap-anywhere">{browserId}</code>
          </details>
          <button type="button" className="action justify-self-start" onClick={disable}>{t("Turn off analytics")}</button>
        </>
      )}
      {browserId === null && (
        <form className="panel-stack" onSubmit={allow}>
          <label className="flex items-start gap-2"><input type="checkbox" required />
            <span>{t("I am 18 or older, or I am the parent or guardian giving permission on behalf of a minor. I consent to optional analytics and the transfer described above.")}</span>
          </label>
          <button className="action justify-self-start" disabled={busy}>{t("Allow analytics")}</button>
        </form>
      )}
      {failed && <p role="alert">{t("Could not save your analytics preference. Please try again.")}</p>}
    </div>
  );
}

export function PrivacyContactForm() {
  const { t } = useLanguage();
  const [status, setStatus] = useState<"ready" | "sending" | "sent" | "failed" | "limited">("ready");
  const lastSubmission = useRef<{ id: string; message: string; replyEmail: string } | null>(null);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const message = String(values.get("message") ?? "").trim();
    const replyEmail = String(values.get("replyEmail") ?? "").trim();
    setStatus("sending");
    try {
      if (lastSubmission.current?.message !== message || lastSubmission.current?.replyEmail !== replyEmail) {
        lastSubmission.current = { id: crypto.randomUUID(), message, replyEmail };
      }
      const response = await submitPrivacyData("/api/privacy-contact", lastSubmission.current);
      if (response.ok) {
        lastSubmission.current = null;
        setStatus("sent");
      } else {
        setStatus(response.status === 429 ? "limited" : "failed");
      }
    } catch {
      setStatus("failed");
    }
  }

  if (status === "sent") return <p role="status">{t("Your privacy request was sent.")}</p>;

  return (
    <form onSubmit={send} className="panel-stack">
      <label className="grid gap-1">
        {t("Your privacy request")}
        <textarea name="message" required rows={4} maxLength={PRIVACY_MESSAGE_LIMIT} />
      </label>
      <label className="grid gap-1">
        {t("Reply email (optional)")}
        <input name="replyEmail" type="email" autoComplete="email" maxLength={254} />
      </label>
      <p className="report-secondary">{t("Leave a reply email if you want a response. Please avoid sharing passwords, identity numbers or sensitive details.")}</p>
      <label className="flex items-start gap-2"><input type="checkbox" required />
        <span>{t("I am 18 or older, or I am submitting on behalf of a minor as their parent or guardian. I consent to the use and transfer of this submission as described above.")}</span>
      </label>
      <button className="action action-primary justify-self-start" disabled={status === "sending"}>{t("Send privacy request")}</button>
      {status === "failed" && <p role="alert">{t("Could not send your privacy request. Please try again.")}</p>}
      {status === "limited" && <p role="alert">{t("Too many privacy requests. Wait a minute and try again.")}</p>}
    </form>
  );
}
