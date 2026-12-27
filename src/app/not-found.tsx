import { Localized } from "@/components/LanguageProvider";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { ThemeToggle } from "@/components/ThemeToggle";
import Link from "next/link";
import { SAFETY_DISCLAIMER_SHORT } from "@/lib/constants";

export default function NotFound() {
  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center p-6">
      <div className="w-full max-w-md border-2 border-(--ink) bg-(--surface) p-6">
        <div className="mb-3 flex items-center justify-end gap-2">
          <LanguageSwitch />
          <ThemeToggle />
        </div>
        <div className="font-mono-num text-[11px] font-bold tracking-wider text-(--danger) uppercase">
          <Localized message="ERROR 404 / ZONE NOT FOUND" />
        </div>
        <h1 className="mt-2 text-[20px] font-bold"><Localized message="Dispatch zone does not exist" /></h1>
        <p className="mt-2 text-[13px] leading-relaxed text-(--muted)">
          <Localized message="Check the link shared in your Facebook or WhatsApp group, or open one of the seeded Malaysia corridors below." />
        </p>
        <div className="mt-4 flex flex-col gap-2">
          <Link
            href="/zone/shah-alam-sri-muda"
            className="action action-primary font-mono-num tracking-wider uppercase"
          >
            <Localized message="OPEN SHAH ALAM / SRI MUDA (FLASH)" />
          </Link>
          <Link
            href="/zone/kelantan-pasir-mas"
            className="action font-mono-num tracking-wider uppercase"
          >
            <Localized message="OPEN PASIR MAS / RANTAU PANJANG (MONSOON)" />
          </Link>
        </div>
        <p className="mt-5 border-t border-(--line) pt-3 text-[10px] text-(--muted)">
          <Localized message={SAFETY_DISCLAIMER_SHORT} />
        </p>
      </div>
    </main>
  );
}
