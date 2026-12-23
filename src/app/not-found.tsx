import { Localized } from "@/components/LanguageProvider";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import Link from "next/link";
import { SAFETY_DISCLAIMER_SHORT } from "@/lib/constants";

export default function NotFound() {
  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center bg-[#F5F4F0] p-6 text-[#14171A]">
      <div className="w-full max-w-md border-2 border-[#14171A] bg-[#FFFFFF] p-6">
        <div className="mb-3 flex justify-end"><LanguageSwitch /></div>
        <div className="font-mono-num text-[11px] font-bold tracking-wider text-[#B42318] uppercase">
          <Localized message="ERROR 404 / ZONE NOT FOUND" />
        </div>
        <h1 className="mt-2 text-[20px] font-bold"><Localized message="Dispatch zone does not exist" /></h1>
        <p className="mt-2 text-[13px] leading-relaxed text-[#474E56]">
          <Localized message="Check the link shared in your Facebook or WhatsApp group, or open one of the seeded Malaysia corridors below." />
        </p>
        <div className="mt-4 flex flex-col gap-2">
          <Link
            href="/zone/shah-alam-sri-muda"
            className="border border-[#14171A] bg-[#14171A] px-3 py-2 text-center font-mono-num text-[11px] font-bold tracking-wider text-[#F5F4F0] uppercase"
          >
            <Localized message="OPEN SHAH ALAM / SRI MUDA (FLASH)" />
          </Link>
          <Link
            href="/zone/kelantan-pasir-mas"
            className="border border-[#14171A] bg-[#FFFFFF] px-3 py-2 text-center font-mono-num text-[11px] font-bold tracking-wider text-[#14171A] uppercase hover:bg-[#EAE8E1]"
          >
            <Localized message="OPEN PASIR MAS / RANTAU PANJANG (MONSOON)" />
          </Link>
        </div>
        <p className="mt-5 border-t border-[#C8CDD2] pt-3 text-[10px] text-[#66707A]">
          <Localized message={SAFETY_DISCLAIMER_SHORT} />
        </p>
      </div>
    </main>
  );
}
