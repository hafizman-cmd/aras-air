import { X } from "lucide-react";
import type { RefObject } from "react";
import { useLanguage } from "./LanguageProvider";
import { SAFETY_DISCLAIMER_SHORT } from "@/lib/constants";

export function FirstVisitGuide({
  onDismiss,
  onChooseZone,
  onOpenGuide,
}: {
  onDismiss: () => void;
  onChooseZone: () => void;
  onOpenGuide: () => void;
}) {
  const { t } = useLanguage();
  return (
    <aside
      id="dispatch-guide"
      className="dispatch-guide aras-scroll"
      aria-labelledby="dispatch-guide-title"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onDismiss();
        }
      }}
    >
      <div className="guide-heading">
        <h2 id="dispatch-guide-title">{t("Choose a zone or zoom in for local reports.")}</h2>
        <button type="button" className="action action-quiet icon-action" aria-label={t("Dismiss guide")} onClick={onDismiss}>
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <div className="guide-actions">
        <button type="button" className="action action-primary" onClick={onChooseZone}>{t("Choose zone")}</button>
        <button type="button" className="action action-quiet" aria-haspopup="dialog" onClick={onOpenGuide}>{t("Quick guide")}</button>
      </div>
    </aside>
  );
}

export function QuickGuideDialog({ dialog, onDismiss, onChooseZone }: {
  dialog: RefObject<HTMLDialogElement | null>;
  onDismiss: () => void;
  onChooseZone: () => void;
}) {
  const { t } = useLanguage();
  return (
    <dialog ref={dialog} id="quick-guide-dialog" className="app-dialog aras-scroll" aria-labelledby="quick-guide-title" onClose={onDismiss}>
      <div className="dialog-heading">
        <h2 id="quick-guide-title">{t("Quick guide")}</h2>
        <button type="button" className="action action-quiet icon-action" aria-label={t("Dismiss guide")} onClick={() => dialog.current?.close()}>
          <X size={19} aria-hidden="true" />
        </button>
      </div>
      <div className="guide-content">
        <ul>
          <li>{t("Tap an active pin for details. Check the overview for reported flood status.")}</li>
          <li>{t("Tap + Report and set the pin on the map. Outside a zone, you can post to Nearby reports.")}</li>
          <li>{t("Admins review recurring clusters of reports and publish zones.")}</li>
        </ul>
        <p>{t(SAFETY_DISCLAIMER_SHORT)}</p>
        <details className="guide-install">
          <summary>{t("Add Aras Air to your home screen")}</summary>
          <dl>
            <div>
              <dt>{t("Android (Chrome)")}</dt>
              <dd>{t("Open Aras Air in Chrome and tap the three-dot menu. Choose Install and create shortcut or Add to Home screen, then follow the prompts.")}</dd>
            </div>
            <div>
              <dt>{t("iPhone (Safari)")}</dt>
              <dd>{t("Open Aras Air in Safari and tap Share (in the page menu on some versions). Choose Add to Home Screen, turn on Open as Web App if shown, then tap Add.")}</dd>
            </div>
          </dl>
        </details>
        <div className="guide-actions">
          <button type="button" className="action" onClick={() => {
            dialog.current?.close();
            onChooseZone();
          }}>{t("Choose zone")}</button>
          <button type="button" className="action action-primary" onClick={() => dialog.current?.close()}>{t("Got it")}</button>
        </div>
      </div>
    </dialog>
  );
}
