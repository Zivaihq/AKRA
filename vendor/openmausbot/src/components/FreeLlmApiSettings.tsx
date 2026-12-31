import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, Loader2, RefreshCw, RotateCw } from "lucide-react";
import { SettingsEmptyRow, SettingsGroup, SettingsRows, StatusDot } from "./SettingsPrimitives";

const DEFAULT_ENDPOINT = "http://127.0.0.1:31415";

interface FreeLlmApiStatus {
  running?: boolean;
  starting?: boolean;
  endpoint?: string;
  /** Loopback proxy that forwards the dashboard without X-Frame-Options / frame-ancestors. */
  embedEndpoint?: string;
  error?: string;
}

type Invoke = (channel: string, ...args: unknown[]) => Promise<unknown>;

/** AKRA's preload bridge is the only way to start the embedded router from the UI. */
function electronInvoke(): Invoke | null {
  const bridge = (window as unknown as { electronAPI?: { invoke?: unknown } }).electronAPI;
  return bridge && typeof bridge.invoke === "function" ? bridge.invoke as Invoke : null;
}

async function probeLoopback(endpoint: string): Promise<boolean> {
  if (typeof fetch !== "function") return false;
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 1800) : null;
  try {
    // An opaque no-cors read is enough: the dashboard itself is shown in the frame below.
    await fetch(endpoint + "/", { mode: "no-cors", cache: "no-store", signal: controller?.signal });
    return true;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

type Phase = "checking" | "running" | "unavailable";

/**
 * The whole FreeLLMAPI router inside OpenMausBot's AI settings: the embedded server's
 * dashboard (providers, keys, models, routing profiles, fallbacks, usage and settings)
 * fills the section. Inside AKRA the router starts with the OpenMausBot stack and is
 * reached through the `freellmapi:*` IPC channels; in a plain browser the local
 * endpoint is probed instead.
 */
export function FreeLlmApiSettings() {
  const [phase, setPhase] = useState<Phase>("checking");
  const [endpoint, setEndpoint] = useState(DEFAULT_ENDPOINT);
  const [frameSource, setFrameSource] = useState(DEFAULT_ENDPOINT);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const resolve = useCallback(async (restart: boolean) => {
    setBusy(true);
    if (!restart) setPhase((current) => (current === "running" ? current : "checking"));
    setError("");
    const invoke = electronInvoke();
    try {
      if (invoke) {
        let result = await invoke(restart ? "freellmapi:restart" : "freellmapi:status") as FreeLlmApiStatus | null;
        // start() joins an in-flight start and resolves once the router is up.
        if (!result || !result.running) {
          result = await invoke("freellmapi:start") as FreeLlmApiStatus | null;
        }
        if (!alive.current) return;
        if (result && result.running && result.endpoint) {
          const next = result.endpoint.replace(/\/+$/, "");
          setEndpoint(next);
          setFrameSource((result.embedEndpoint || result.endpoint).replace(/\/+$/, ""));
          setPhase("running");
        } else {
          setError((result && result.error) || "The embedded FreeLLMAPI router did not answer.");
          setPhase("unavailable");
        }
      } else {
        const ok = await probeLoopback(DEFAULT_ENDPOINT);
        if (!alive.current) return;
        setEndpoint(DEFAULT_ENDPOINT);
        setFrameSource(DEFAULT_ENDPOINT);
        setPhase(ok ? "running" : "unavailable");
        if (!ok) setError("FreeLLMAPI is not running on this computer. Open OpenMausBot in AKRA to start it with the stack.");
      }
    } catch (cause) {
      if (!alive.current) return;
      setError(cause instanceof Error && cause.message ? cause.message : "Could not reach FreeLLMAPI.");
      setPhase("unavailable");
    } finally {
      if (alive.current) setBusy(false);
    }
  }, []);

  useEffect(() => { void resolve(false); }, [resolve]);

  const running = phase === "running";
  return (
    <SettingsGroup
      block="freellmapi"
      label="FreeLLMAPI"
      description="The whole FreeLLMAPI router runs inside OpenMausBot: every provider, API key, model, routing profile, fallback chain, usage chart and setting is managed right here. Point any coding agent at the local endpoint and it shares this one OpenAI-compatible router."
      actions={<>
        <a
          href={frameSource + "/"}
          target="_blank"
          rel="noreferrer"
          data-freellmapi-open=""
          className="settings-quiet inline-flex cursor-pointer items-center gap-1.5"
        >
          Open in browser <ExternalLink size={12} aria-hidden="true" />
        </a>
        <button
          type="button"
          data-freellmapi-restart=""
          onClick={() => void resolve(true)}
          disabled={busy || !electronInvoke()}
          title={electronInvoke() ? "Restart the embedded router" : "Restarting is available inside AKRA"}
          className="settings-quiet inline-flex cursor-pointer items-center gap-1.5 disabled:opacity-40"
        >
          <RotateCw size={13} aria-hidden="true" /> Restart
        </button>
        <button
          type="button"
          data-freellmapi-refresh=""
          onClick={() => void resolve(false)}
          disabled={busy}
          className="settings-quiet inline-flex cursor-pointer items-center gap-1.5 disabled:opacity-40"
        >
          {busy ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={13} aria-hidden="true" />}
          {busy ? "Checking…" : "Refresh"}
        </button>
      </>}
      footnote={error
        ? <span role="alert" className="text-danger">{error}</span>
        : running ? "The dashboard below is the full FreeLLMAPI app, embedded from the router running in OpenMausBot." : undefined}
    >
      <SettingsRows>
        <div
          data-freellmapi-status={phase}
          className="flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2.5 text-[13px] leading-[18px] text-ink-secondary"
        >
          <StatusDot tone={running ? "success" : phase === "unavailable" ? "warning" : null} />
          <span className="text-ink">
            {running ? "Running" : phase === "checking" ? "Starting FreeLLMAPI…" : "Not running"}
          </span>
          {running && <code data-freellmapi-endpoint="" className="rounded-md bg-ink/[0.05] px-1.5 py-0.5 font-mono text-[12px] text-ink">{endpoint}</code>}
          {running && <span>OpenAI-compatible API: <code className="font-mono text-[12px] text-ink">{endpoint}/v1</code></span>}
        </div>
      </SettingsRows>
      {running ? (
        <div className="overflow-hidden rounded-[12px] bg-white shadow-[inset_0_0_0_0.5px_var(--settings-edge)]">
          <iframe
            data-freellmapi-dashboard=""
            title="FreeLLMAPI"
            src={frameSource + "/"}
            allow="clipboard-read; clipboard-write"
            className="block h-[860px] max-h-[78vh] min-h-[520px] w-full border-0 bg-white"
          />
        </div>
      ) : (
        <SettingsRows>
          <SettingsEmptyRow>
            {phase === "checking"
              ? "Waking the embedded FreeLLMAPI router…"
              : "Start the OpenMausBot stack in AKRA (open ARGON or any bot chat) and FreeLLMAPI starts with it. Then its full dashboard appears here."}
          </SettingsEmptyRow>
        </SettingsRows>
      )}
    </SettingsGroup>
  );
}
