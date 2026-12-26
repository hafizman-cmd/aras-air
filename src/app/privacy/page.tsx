import type { Metadata } from "next";
import Link from "next/link";
import { Localized } from "@/components/LanguageProvider";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { translate } from "@/lib/language";
import { getPrivacyOperator } from "@/lib/privacy-server";
import { getServerLanguage } from "@/lib/server-language";
import { AnalyticsPreference, PrivacyContactForm } from "./PrivacyForms";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: translate(await getServerLanguage(), "Privacy and analytics") };
}

export default function PrivacyPage() {
  const operator = getPrivacyOperator();
  return (
    <main className="admin-page privacy-page panel-stack">
      <div className="admin-section-title">
        <Link href="/" className="action" prefetch={false}><Localized message="Public map" /></Link>
        <LanguageSwitch />
      </div>
      <h1><Localized message="Privacy and analytics" /></h1>
      {operator ? (
        <>
          <p><Localized message="{0} operates Aras Air and handles the data described on this page." values={[operator]} /></p>
          <p><Localized message="Aras Air uses Vercel for hosting and Supabase for storage. These providers help process submissions and analytics data outside Malaysia. Submission rate limits use a short-lived, derived request identifier to limit abuse." /></p>
          <section className="admin-card panel-stack" aria-labelledby="privacy-analytics">
            <h2 id="privacy-analytics"><Localized message="Optional usage analytics" /></h2>
            <p><Localized message="If you opt in, this browser sends a random browser ID and an open ID when it opens the map online. Aras Air records the hour and your consent to count total opens and unique browsers. Signed-in admins see aggregate counts." /></p>
            <p><Localized message="The analytics records are stored with Supabase in Tokyo, Japan. Opens are kept for 30 Malaysian calendar days. Consent records are kept while your browser is active and removed after at least 30 days of inactivity." /></p>
            <p><Localized message="You can turn off analytics here anytime. The map is available either way. Use the privacy form below to ask about access to or correction of your data." /></p>
            <AnalyticsPreference />
          </section>
          <section className="admin-card panel-stack" aria-labelledby="privacy-contact">
            <h2 id="privacy-contact"><Localized message="Privacy contact" /></h2>
            <p><Localized message="Use this form for privacy questions, complaints, and requests to access or correct your data. Your submission goes to the Aras Air operator to handle your request. The message and any reply email are stored with Supabase in Tokyo, Japan, for up to 90 days, plus the time until the next daily cleanup." /></p>
            <PrivacyContactForm />
          </section>
        </>
      ) : <p><Localized message="Optional analytics and the privacy contact form are currently unavailable." /></p>}
    </main>
  );
}
