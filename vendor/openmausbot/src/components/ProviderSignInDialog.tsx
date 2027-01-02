// A real sign-in for one coding-agent provider: starts the provider's own flow on the server, shows the
// code or link it returns, polls until the engine reports the account, and hands back a pasted code or
// callback URL when the provider ends on one. No fake success: the dialog only closes as signed in after
// the server says the flow succeeded.
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, ExternalLink, Loader2, X } from "lucide-react";
import { api } from "@/state/api";
import { openExternalLink } from "@/lib/app-links";

export interface ProviderSignInStart {
  phase: "waiting" | "succeeded";
  flowId: string | null;
  authorizationUrl: string | null;
  expiresAt: string | null;
  userCode?: string;
  kind?: "pasted-code";
}

interface ProviderSignInStatus extends Omit<ProviderSignInStart, "phase"> {
  phase: "waiting" | "verifying" | "succeeded" | "failed" | "expired" | "cancelled";
  message?: string;
  output?: string[];
}

const POLL_MS = 2_000;

function endedText(status: ProviderSignInStatus): string {
  if (status.message) return status.message;
  if (status.phase === "expired") return "This sign-in expired. Start sign-in again.";
  if (status.phase === "cancelled") return "Sign-in was cancelled.";
  return "Sign-in did not finish. Start it again.";
}

export function ProviderSignInDialog({
  instanceId, displayName, authenticationMethod, onClose, onDone,
}: {
  instanceId: string;
  displayName: string;
  /** The provider's sign-in routing from /providers; decides whether a pasted code or callback URL is needed. */
  authenticationMethod?: string | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const base = `/api/coding-agents/providers/instances/${encodeURIComponent(instanceId)}/sign-in`;
  const [auth, setAuth] = useState<ProviderSignInStatus | null>(null);
  const [starting, setStarting] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [handed, setHanded] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);
  const openedFor = useRef<string | null>(null);
  const succeeded = auth?.phase === "succeeded";
  const flowId = auth?.flowId ?? null;
  const active = Boolean(auth && (auth.phase === "waiting" || auth.phase === "verifying") && flowId);

  const finish = useCallback(() => {
    onDone();
  }, [onDone]);

  const start = useCallback(async () => {
    setStarting(true);
    setError(null);
    setHanded("");
    try {
      const answer = await api<{ auth: ProviderSignInStatus }>(base, { method: "POST", body: JSON.stringify({}) });
      setAuth(answer.auth);
      if (answer.auth.phase === "succeeded") finish();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setStarting(false);
    }
  }, [base, finish]);

  useEffect(() => { void start(); }, [start]);

  // Poll the engine's own flow while it waits for the person to finish in the browser.
  useEffect(() => {
    if (!active || !flowId) return;
    if (succeeded) return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      void api<{ auth: ProviderSignInStatus }>(`${base.replace(/\/sign-in$/, "/auth-status")}`, {
        method: "POST",
        body: JSON.stringify({ flowId }),
      }).then((answer) => {
        if (cancelled) return;
        setAuth(answer.auth);
        setError(null);
        if (answer.auth.phase === "succeeded") finish();
      }).catch((cause: unknown) => {
        if (cancelled) return;
        setError(cause instanceof Error ? cause.message : String(cause));
      });
    }, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [active, base, finish, flowId, succeeded]);

  // Open the provider's own sign-in page once per flow. The page is the only place a code is entered.
  useEffect(() => {
    if (!auth?.authorizationUrl || auth.kind === "pasted-code") return;
    if (succeeded || auth.phase === "failed" || auth.phase === "expired" || auth.phase === "cancelled") return;
    const key = auth.flowId ?? auth.authorizationUrl;
    if (openedFor.current === key) return;
    openedFor.current = key;
    void openExternalLink(auth.authorizationUrl).catch(() => {});
  }, [auth, succeeded]);

  const copyCode = async () => {
    if (!auth?.userCode) return;
    try {
      await navigator.clipboard.writeText(auth.userCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1_500);
    } catch { /* selecting the code by hand still works */ }
  };

  const submitHanded = async () => {
    const value = handed.trim();
    if (!value || !flowId) return;
    setSubmitting(true);
    setError(null);
    try {
      const answer = await api<{ auth: ProviderSignInStatus }>(base, {
        method: "POST",
        body: JSON.stringify({ flowId, [authenticationMethod === "callback-url" ? "callbackUrl" : "code"]: value }),
      });
      const next = answer.auth ?? { phase: "succeeded", flowId, authorizationUrl: null, expiresAt: null };
      setAuth(next);
      setHanded("");
      if (next.phase === "succeeded") finish();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSubmitting(false);
    }
  };

  const cancel = async () => {
    try {
      if (flowId && active) {
        await api(`${base.replace(/\/sign-in$/, "/cancel")}`, { method: "POST", body: JSON.stringify({ flowId }) });
      }
    } catch { /* closing the dialog is still safe: the flow expires on its own */ }
    onClose();
  };

  const needsHandBack = auth?.kind === "pasted-code" || authenticationMethod === "callback-url" || authenticationMethod === "paste-code";
  const browserPkce = authenticationMethod === "browser-pkce";
  const terminated = auth && ["failed", "expired", "cancelled"].includes(auth.phase);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" role="dialog" aria-modal="true" aria-label={`Sign in to ${displayName}`}>
      <div data-provider-signin-dialog={instanceId} className="flex w-full max-w-md flex-col gap-4 rounded-xl border border-hairline bg-app p-5 text-ink shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <h3 className="text-[15px] font-medium">Sign in to {displayName}</h3>
            <p className="text-[12px] text-ink-secondary">This uses {displayName}&rsquo;s own sign-in; nothing is entered here except a code or link it hands back.</p>
          </div>
          <button type="button" aria-label="Close sign-in" data-provider-signin-close="" className="cursor-pointer text-ink-secondary hover:text-ink" onClick={() => void cancel()}>
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        {starting && (
          <p className="flex items-center gap-2 text-[13px] text-ink-secondary"><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Starting sign-in…</p>
        )}

        {!starting && succeeded && (
          <p className="flex items-center gap-2 text-[13px] text-success" data-provider-signin-result="succeeded"><Check size={14} aria-hidden="true" /> Signed in. Reloading {displayName}…</p>
        )}

        {!starting && auth && !succeeded && !terminated && (
          <>
            {auth.authorizationUrl && (
              <button type="button" data-provider-signin-open="" className="ui-button ui-button-primary inline-flex w-fit cursor-pointer items-center gap-1.5"
                onClick={() => { void openExternalLink(auth.authorizationUrl!).catch(() => {}); }}>
                <ExternalLink size={13} aria-hidden="true" /> Open {displayName} sign-in page
              </button>
            )}
            {auth.userCode && (
              <div className="flex flex-col gap-1">
                <span className="text-[12px] text-ink-secondary">Enter this code on the sign-in page:</span>
                <div className="flex items-center gap-2">
                  <code data-provider-signin-code="" className="flex-1 rounded-md border border-hairline bg-ink/[0.03] px-2.5 py-1.5 font-mono text-[16px] tracking-wider">{auth.userCode}</code>
                  <button type="button" className="settings-quiet ui-button inline-flex cursor-pointer items-center gap-1" onClick={() => void copyCode()}>
                    {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />} {copied ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>
            )}
            {needsHandBack && flowId && (
              <div className="flex flex-col gap-1.5">
                <label className="text-[12px] text-ink-secondary" htmlFor={`provider-signin-handback-${instanceId}`}>
                  {authenticationMethod === "callback-url" ? "Paste the full redirect address from your browser after signing in:" : "Paste the code or redirect address the sign-in page shows:"}
                </label>
                <div className="flex items-center gap-2">
                  <input id={`provider-signin-handback-${instanceId}`} data-provider-signin-handback="" className="min-w-0 flex-1 rounded-md border border-hairline bg-app px-2.5 py-1.5 text-[13px] text-ink outline-none focus:border-accent"
                    value={handed} onChange={(event) => setHanded(event.target.value)} placeholder={authenticationMethod === "callback-url" ? "http://127.0.0.1:…" : "Code or redirect address"} autoComplete="off" spellCheck={false} />
                  <button type="button" data-provider-signin-submit="" className="ui-button ui-button-primary cursor-pointer disabled:opacity-40" disabled={!handed.trim() || submitting} onClick={() => void submitHanded()}>
                    {submitting ? "Checking…" : "Continue"}
                  </button>
                </div>
              </div>
            )}
            <p className="flex items-center gap-2 text-[12px] text-ink-secondary" data-provider-signin-phase={auth.phase}>
              <Loader2 size={12} className="animate-spin" aria-hidden="true" />
              {browserPkce ? `Waiting for you to finish signing in with ${displayName} in the browser…` : "Waiting for sign-in to finish…"}
            </p>
            {auth.output && auth.output.length > 0 && (
              <details className="text-[12px] text-ink-secondary">
                <summary className="cursor-pointer">Details</summary>
                <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-words rounded bg-ink/[0.03] p-2 font-mono text-[11px]">{auth.output.join("\n")}</pre>
              </details>
            )}
          </>
        )}

        {!starting && terminated && auth && (
          <>
            <p className="text-[13px] text-danger" data-provider-signin-result={auth.phase}>{endedText(auth)}</p>
            <button type="button" data-provider-signin-retry="" className="ui-button ui-button-primary w-fit cursor-pointer" onClick={() => void start()}>Start sign-in again</button>
          </>
        )}

        {error && <p className="text-[12px] text-danger" data-provider-signin-error="">{error}</p>}

        {!succeeded && (
          <div className="flex justify-end">
            <button type="button" className="ui-button ui-button-ghost cursor-pointer" onClick={() => void cancel()}>Cancel</button>
          </div>
        )}
      </div>
    </div>
  );
}
