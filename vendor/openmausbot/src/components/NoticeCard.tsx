import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { ArrowUpRight, X } from "lucide-react";
import { openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";

/** In-flow square white banner at the top of the OpenMausBot view so notices never cover chat text, the composer, or the typing bar. */
const CORNERS = {
  "bottom-start": "",
  "top-end": "max-md:[[data-notice=cli-login]~&]:hidden",
};

export function NoticeCard({ titleId, icon: Icon, title, onDismiss, dismissLabel = t("notice.dismiss"), notice, layer = "z-40", corner = "bottom-start", children }: {
  titleId: string; icon: ComponentType<{ size?: number; className?: string }>; title: string; onDismiss: () => void;
  dismissLabel?: string;
  notice?: string;
  layer?: string;
  corner?: keyof typeof CORNERS;
  children: ReactNode;
}) {
  return <aside aria-labelledby={titleId} data-notice={notice} data-notice-card="" onKeyDown={event => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onDismiss(); }
  }} className={`relative ${CORNERS[corner]} ${layer} mx-3 mt-2 shrink-0 border border-black/10 bg-white p-3.5 text-[#111] shadow-[0_8px_24px_rgba(0,0,0,0.12)]`}>
    <div className="flex items-start justify-between gap-3">
      <div className="flex items-start gap-2.5">
        <Icon size={16} className="mt-0.5 shrink-0 text-[#444]" aria-hidden="true" />
        <h2 id={titleId} className="text-[14px] font-semibold text-[#111]">{title}</h2>
      </div>
      <button type="button" onClick={onDismiss} aria-label={dismissLabel} className="shrink-0 p-1 text-[#666] hover:bg-black/5 hover:text-[#111]"><X size={16} /></button>
    </div>
    {children}
    <p role="status" className="sr-only">{title}</p>
  </aside>;
}

export const PRIMARY_BUTTON = "ui-button ui-button-primary min-h-9 gap-1.5 px-3 py-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

export function LinkButton({ url, label, onOpened, className = PRIMARY_BUTTON }: { url: string; label: string; onOpened?: () => void; className?: string }) {
  const [failed, setFailed] = useState(false);
  return <div>
    <button type="button" className={className} onClick={() => {
      setFailed(false);
      void openExternalLink(url).then(onOpened).catch(() => setFailed(true));
    }}>
      {label}<ArrowUpRight size={14} aria-hidden="true" />
    </button>
    {failed && <p role="alert" className="mt-2 text-[12px] text-danger">
      {t("notice.openFailed")}
    </p>}
  </div>;
}

export function NotNowButton({ onClick, label = t("notice.notNow") }: { onClick: () => void; label?: string }) {
  return <button type="button" className="py-2 text-[12px] text-ink-secondary hover:text-ink" onClick={onClick}>{label}</button>;
}

export function NoticeToast({ text, onDone }: { text: string; onDone: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onDone, 5_000);
    return () => clearTimeout(timer);
  }, [text]);
  // In normal flow at the top of its view, like AKRA's other square white toasts: it never covers chat text, the composer, or the typing bar.
  return <p role="status" data-notice-toast className="mx-3 mt-2 block shrink-0 border border-black/10 bg-white px-3.5 py-2.5 text-[13px] text-[#111] shadow-[0_8px_24px_rgba(0,0,0,0.12)]">{text}</p>;
}
