import { useEffect, useState } from "react";
import { Loader2, PackageOpen, RefreshCw, Sparkles, X } from "lucide-react";
import { updaterMessage, useUpdaterState } from "@/lib/updater";
import { productName } from "../lib/brand";
import { t } from "@/lib/i18n";
import { NoticeToast } from "./NoticeCard";

// AKRA keeps one toast look: a square white card in normal flow, so it can
// never sit on top of chat text, the composer, or the typing bar.
const primaryAction =
  "flex flex-1 items-center justify-center gap-1.5 border border-[#111] bg-[#111] px-3 py-1.5 text-[13px] font-medium text-white transition-colors hover:bg-[#2a2a2a] disabled:cursor-default disabled:border-black/10 disabled:bg-[#f2f2f3] disabled:text-[#666]";

// electron-updater surfaces failures as a whole HTTP dump (status line, every header, stack trace).
function friendlyError(message?: string): string {
  if (!message) return t("update.banner.somethingWrong");
  if (/cannot find .*\.yml|404/i.test(message))
    return t("update.banner.noRelease");
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|net::/i.test(message))
    return t("update.banner.offline");
  return message.split("\n")[0].slice(0, 140);
}

type UpdateBannerProps = {
  sidebarIndicator?: boolean;
};

/** Said once, the first time the person looks at the window after the app updated itself while they were away. */
function UpdatedLine({ version, onSeen }: { version: string; onSeen: () => void }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (shown) return;
    const look = () => {
      if (document.visibilityState === "visible" && document.hasFocus()) setShown(true);
    };
    look();
    window.addEventListener("focus", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      window.removeEventListener("focus", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, [shown]);
  return shown ? <NoticeToast text={t("update.updatedItself", { app: productName(), version })} onDone={onSeen} /> : null;
}

export function UpdateBanner({ sidebarIndicator = false }: UpdateBannerProps) {
  const s = useUpdaterState();
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [pending, setPending] = useState<"install" | "check" | null>(null);
  const status = s?.status;
  useEffect(() => setPending(null), [status]);

  if (s?.updated && ["idle", "checking", "downloading", "preparing"].includes(s.status)) {
    return <UpdatedLine version={s.updated} onSeen={() => void window.ogb?.updater?.seen?.().catch(() => {})} />;
  }
  if (!s || s.status === "idle" || s.status === "checking" || s.status === "downloading" || s.status === "preparing") return null;
  if (sidebarIndicator && (s.status === "downloaded" || s.status === "installing")) return null;
  const key = `${s.status}:${s.version ?? ""}`;
  if (dismissed === key) return null;
  const updater = window.ogb!.updater!;

  const installing = s.status === "installing";
  // Ubuntu system packages can't be swapped under a running app: the command is copied and a terminal opens.
  const handoff = s.installMode === "handoff";

  const title =
    s.status === "downloaded"
      ? t("update.banner.ready", { app: productName(), version: s.version ?? "" })
      : installing
        ? handoff
          ? t("settings.updates.openingTerminal")
          : t("settings.updates.restarting")
        : s.status === "handed-off"
          ? t("update.banner.finishInTerminal")
          : t("update.banner.failed");
  const subtitle =
    s.status === "downloaded"
      ? handoff
        ? t("update.banner.copyCommand")
        : s.installsByItself
          ? t("update.card.idleNote", { app: productName() })
          : t("update.banner.restartToFinish")
      : installing
        ? handoff
          ? t("update.banner.copying")
          : updaterMessage(s) || t("update.banner.reopening", { app: productName() })
        : s.status === "handed-off"
          ? `${updaterMessage(s) ? `${updaterMessage(s)} ` : ""}${s.terminalOpened ? t("update.banner.copiedOpened") : t("update.banner.copiedPaste")}`
          : s.retryable === false && s.messageKey !== "native.update.restartDeferred"
            ? t("update.banner.quitReopen", { error: friendlyError(updaterMessage(s, { restart: false })?.split(" Quit and reopen ")[0]), app: productName() })
            : friendlyError(updaterMessage(s));

  return (
    <div data-update-banner className="animate-panel-in mx-3 mt-2 flex shrink-0 flex-col border border-black/10 bg-white p-3.5 text-[#111] shadow-[0_8px_24px_rgba(0,0,0,0.12)]">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center border border-black/10 bg-[#f2f2f3] text-[#111]">
          <Sparkles size={14} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-semibold text-[#111]">{title}</div>
          <div className="mt-0.5 text-[13px] text-[#444]" title={subtitle}>
            {subtitle}
          </div>
        </div>
        {!installing && (
          <button
            onClick={() => setDismissed(key)}
            className="shrink-0 p-1 text-[#666] hover:bg-black/5 hover:text-[#111]"
            title={t("update.banner.dismiss")}
          >
            <X size={14} />
          </button>
        )}
      </div>

      {s.status === "handed-off" && s.command && (
        <code className="mt-2.5 block overflow-x-auto border border-black/10 bg-[#fafafa] px-2 py-1.5 font-mono text-[12px] whitespace-pre text-[#444]">
          {s.command}
        </code>
      )}

      {installing && (
        <div className="mt-2.5 flex gap-2">
          <button
            disabled
            className="flex flex-1 items-center justify-center gap-1.5 border border-black/10 bg-[#f2f2f3] px-3 py-1.5 text-[13px] font-medium text-[#666]"
          >
            <Loader2 size={13} className="animate-spin" /> {t(handoff ? "settings.updates.opening" : "settings.updates.restartingShort")}
          </button>
        </div>
      )}

      {!installing && (
        <div className="mt-2.5 flex gap-2">
          {s.status === "downloaded" && (
            <button
              onClick={() => {
                setPending("install");
                void updater.install();
              }}
              disabled={pending !== null}
              className={primaryAction}
            >
              {pending === "install" ? (
                <>
                  <Loader2 size={13} className="animate-spin" /> {t(handoff ? "settings.updates.opening" : "settings.updates.restartingShort")}
                </>
              ) : handoff ? (
                <>
                  <PackageOpen size={13} /> {t("settings.updates.install")}
                </>
              ) : (
                <>
                  <RefreshCw size={13} /> {t("update.card.restart")}
                </>
              )}
            </button>
          )}
          {s.status === "error" && s.retryable !== false && (
            <button
              onClick={() => {
                setPending("check");
                void updater.check();
              }}
              disabled={pending !== null}
              className="flex flex-1 items-center justify-center gap-1.5 border border-black/10 bg-white px-3 py-1.5 text-[13px] text-[#111] hover:bg-black/5 disabled:text-[#666] disabled:hover:bg-white"
            >
              {pending === "check" ? (
                <>
                  <Loader2 size={13} className="animate-spin" /> {t("common.checking")}
                </>
              ) : (
                t("update.card.tryAgain")
              )}
            </button>
          )}
          <button
            onClick={() => setDismissed(key)}
            disabled={pending !== null}
            className="border border-black/10 bg-white px-3 py-1.5 text-[13px] text-[#444] hover:bg-black/5 hover:text-[#111] disabled:opacity-50 disabled:hover:bg-white"
          >
            {t(s.status === "handed-off" || s.retryable === false ? "update.banner.dismiss" : "update.card.later")}
          </button>
        </div>
      )}
    </div>
  );
}
