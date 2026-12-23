import { ImageResponse } from "next/og";
import { getCategoryMeta, MODE_LABELS } from "@/lib/categories";
import { SAFETY_DISCLAIMER_SHORT } from "@/lib/constants";
import { parseLanguage, translate } from "@/lib/language";
import { getRepository } from "@/lib/repo";
import { formatMytStamp, getEffectiveStatus } from "@/lib/time";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const language = parseLanguage(searchParams.get("lang") ?? undefined);
  const t = translate.bind(null, language);
  const slug = searchParams.get("slug") || "shah-alam-sri-muda";

  const repo = getRepository();
  const payload = await repo.getZonePayload(slug);

  const nowMs = Date.now();
  const stamp = formatMytStamp(new Date(nowMs).toISOString());

  if (!payload) {
    return new ImageResponse(
      (
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            backgroundColor: "#F5F4F0",
            color: "#14171A",
            padding: "56px",
            border: "2px solid #14171A",
            fontFamily: "sans-serif",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ fontSize: 28, fontWeight: 700, letterSpacing: "0.08em" }}>ARAS AIR</div>
            <div style={{ fontSize: 18, color: "#474E56" }}>{stamp}</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ fontSize: 52, fontWeight: 700 }}>{t("Zone Dispatch Board")}</div>
            <div style={{ fontSize: 26, color: "#474E56" }}>
              {t("Street-level flood updates, lorong detours, and offline survival for Malaysia.")}
            </div>
          </div>
          <div style={{ fontSize: 18, color: "#474E56", borderTop: "1px solid #C8CDD2", paddingTop: 18 }}>
            {t(SAFETY_DISCLAIMER_SHORT)}
          </div>
        </div>
      ),
      { width: 1200, height: 630 }
    );
  }

  const { zone, pins, summary } = payload;
  const mode = language === "ms"
    ? `MOD ${t(zone.mode === "flash" ? "Flash" : "Monsoon").toUpperCase()}`
    : `${MODE_LABELS[zone.mode].code} MODE`;
  const topActive = pins
    .filter((p) => getEffectiveStatus(p, nowMs) === "active")
    .slice(0, 3);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#F5F4F0",
          color: "#14171A",
          padding: "48px 54px",
          fontFamily: "sans-serif",
          borderTop: summary.hazard > 0 ? "12px solid #B42318" : "12px solid #14171A",
        }}
      >
        {/* Top bar */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderBottom: "1px solid #C8CDD2",
            paddingBottom: "20px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
            <div
              style={{
                backgroundColor: "#14171A",
                color: "#F5F4F0",
                fontSize: "20px",
                fontWeight: 700,
                padding: "8px 14px",
                letterSpacing: "0.1em",
              }}
            >
              ARAS AIR
            </div>
            <div
              style={{
                border: "1px solid #14171A",
                color: "#14171A",
                fontSize: "18px",
                fontWeight: 700,
                padding: "7px 14px",
                letterSpacing: "0.08em",
              }}
            >
              {mode}
            </div>
          </div>
          <div style={{ fontSize: "20px", color: "#474E56", fontWeight: 600 }}>{stamp}</div>
        </div>

        {/* Title & counts */}
        <div style={{ display: "flex", flexDirection: "column", gap: "22px", marginTop: "12px" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            <div style={{ fontSize: "18px", color: "#474E56", letterSpacing: "0.08em" }}>
              {`${zone.state.toUpperCase()} / /zone/${zone.slug}`}
            </div>
            <div style={{ fontSize: "50px", fontWeight: 700, lineHeight: 1.08 }}>{zone.name}</div>
          </div>

          <div style={{ display: "flex", gap: "16px" }}>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                border: "1px solid #C8CDD2",
                backgroundColor: "#FFFFFF",
                padding: "14px 24px",
                minWidth: "165px",
              }}
            >
              <span style={{ fontSize: "14px", color: "#474E56", letterSpacing: "0.08em" }}>
                {t("Active").toUpperCase()}
              </span>
              <span style={{ fontSize: "40px", fontWeight: 700 }}>{summary.active}</span>
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                border: summary.hazard > 0 ? "2px solid #B42318" : "1px solid #C8CDD2",
                backgroundColor: summary.hazard > 0 ? "#FEF3F2" : "#FFFFFF",
                padding: "14px 24px",
                minWidth: "165px",
              }}
            >
              <span
                style={{
                  fontSize: "14px",
                  color: summary.hazard > 0 ? "#B42318" : "#474E56",
                  letterSpacing: "0.08em",
                }}
              >
                {t("High risk").toUpperCase()}
              </span>
              <span
                style={{
                  fontSize: "40px",
                  fontWeight: 700,
                  color: summary.hazard > 0 ? "#B42318" : "#14171A",
                }}
              >
                {summary.hazard}
              </span>
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                border: "1px solid #C8CDD2",
                backgroundColor: "#FFFFFF",
                padding: "14px 24px",
                minWidth: "165px",
              }}
            >
              <span style={{ fontSize: "14px", color: "#474E56", letterSpacing: "0.08em" }}>
                {t("Cleared").toUpperCase()}
              </span>
              <span style={{ fontSize: "40px", fontWeight: 700 }}>{summary.cleared}</span>
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                border: "1px solid #C8CDD2",
                backgroundColor: "#FFFFFF",
                padding: "14px 24px",
                minWidth: "165px",
              }}
            >
              <span style={{ fontSize: "14px", color: "#474E56", letterSpacing: "0.08em" }}>
                {t("Expired").toUpperCase()}
              </span>
              <span style={{ fontSize: "40px", fontWeight: 700 }}>{summary.expired}</span>
            </div>
          </div>

          {/* Top active street rows */}
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {topActive.length > 0 ? (
              topActive.map((pin) => {
                const meta = getCategoryMeta(pin.category);
                return (
                  <div
                    key={pin.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "14px",
                      backgroundColor: "#FFFFFF",
                      border: "1px solid #C8CDD2",
                      padding: "10px 16px",
                      fontSize: "20px",
                    }}
                  >
                    <span
                      style={{
                        fontWeight: 700,
                        fontSize: "15px",
                        padding: "3px 8px",
                        backgroundColor: meta.isHazard ? "#B42318" : "#14171A",
                        color: "#FFFFFF",
                        minWidth: "74px",
                        textAlign: "center",
                      }}
                    >
                      {meta.code}
                    </span>
                    <span style={{ fontWeight: 700 }}>{pin.streetName}</span>
                    <span style={{ color: "#474E56" }}>{`| ${pin.title}`}</span>
                  </div>
                );
              })
            ) : (
              <div
                style={{
                  backgroundColor: "#FFFFFF",
                  border: "1px solid #C8CDD2",
                  padding: "14px 18px",
                  fontSize: "22px",
                  color: "#474E56",
                }}
              >
                {t("No active hazard reports inside TTL window.")}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderTop: "1px solid #C8CDD2",
            paddingTop: "16px",
            fontSize: "16px",
            color: "#474E56",
          }}
        >
          <span>{t(SAFETY_DISCLAIMER_SHORT)}</span>
          <span style={{ fontWeight: 700, color: "#14171A" }}>999 BOMBA / PDRM</span>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: {
        "Cache-Control": "public, max-age=60, s-maxage=60",
      },
    }
  );
}
