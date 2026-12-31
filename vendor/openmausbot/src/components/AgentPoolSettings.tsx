import { useMemo, useState } from "react";
import { Layers, Loader2, RefreshCw } from "lucide-react";
import { cn } from "@/lib/cn";
import {
  loadPoolPreferences,
  normalizePreference,
  POOL_PREFERENCES,
  poolPlanUsage,
  recommendAgentPool,
  savePoolPreferences,
  windowRemaining,
  type AgentPool,
  type PoolPreference,
  type PoolProvider,
  type PooledWindow,
} from "@/lib/agent-pool";
import { usePlanUsage } from "./PlanUsage";
import { Select } from "./Select";
import { SettingsEmptyRow, SettingsGroup, SettingsMark, SettingsRows, StatusDot } from "./SettingsPrimitives";

function browserStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function remainingText(provider: PoolProvider, kind: "fiveHour" | "weekly"): string {
  const left = windowRemaining(provider[kind]);
  return left === null ? "not reported" : `${Math.round(left)}% left`;
}

function resetText(resetsAt: string | null): string {
  if (!resetsAt) return "";
  const at = Date.parse(resetsAt);
  if (!Number.isFinite(at)) return "";
  const date = new Date(at);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return ` · resets ${date.toLocaleString(undefined, sameYear
    ? { weekday: "short", hour: "numeric", minute: "2-digit" }
    : { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`;
}

function barTone(left: number): string {
  return left >= 50 ? "bg-success" : left >= 20 ? "bg-warning" : "bg-danger";
}

function PooledBar({ label, window }: { label: string; window: PooledWindow }) {
  if (!window.available || window.remainingPercent === null) {
    return <div className="text-[12px] leading-4 text-ink-secondary" data-agent-pool-window={window.kind}>{label}: not reported</div>;
  }
  const left = window.remainingPercent;
  const used = Math.max(0, Math.min(100, window.usedPercent ?? 100 - left));
  return (
    <div className="min-w-0" data-agent-pool-window={window.kind} data-agent-pool-left={left}>
      <div className="flex flex-wrap justify-between gap-x-2 text-[12px] leading-4">
        <span className="text-ink-secondary">{label}</span>
        <span className="tabular-nums text-ink">{left}% left{resetText(window.resetsAt)}</span>
      </div>
      <div
        className="mt-1 h-1.5 overflow-hidden rounded-full bg-inset"
        role="meter"
        aria-label={`${label} pooled usage`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={used}
        aria-valuetext={`${left}% left across ${window.members.length} account${window.members.length === 1 ? "" : "s"}`}
      >
        <div className={cn("h-full rounded-full", barTone(left))} style={{ width: `${used}%` }} />
      </div>
    </div>
  );
}

function PoolRow({ pool, preference, best, onChange }: {
  pool: AgentPool;
  preference: PoolPreference;
  best: boolean;
  onChange: (preference: PoolPreference) => void;
}) {
  return (
    <div data-agent-pool-driver={pool.driver} data-agent-pool-preference={preference} className="flex items-start gap-3 px-4 py-3">
      <SettingsMark><Layers size={18} aria-hidden="true" /></SettingsMark>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="text-[14px] leading-5 text-ink">{pool.label} pool</span>
          <span className="text-[12px] leading-4 text-ink-secondary">
            {pool.providers.length} account{pool.providers.length === 1 ? "" : "s"} · {pool.measured > 0 ? `${pool.measured} reporting` : "usage not reported"}
          </span>
          {best && (
            <span data-agent-pool-auto="best" className="rounded-full bg-success/10 px-2 py-0.5 text-[11px] font-medium leading-4 text-success">Auto pick</span>
          )}
        </div>
        <div className="mt-1.5 grid grid-cols-1 gap-x-5 gap-y-1.5 sm:grid-cols-2">
          <PooledBar label="5-hour pooled" window={pool.fiveHour} />
          <PooledBar label="Weekly pooled" window={pool.weekly} />
        </div>
        <div className="mt-2 flex flex-col gap-1">
          {pool.providers.map((provider) => (
            <div key={provider.id} data-agent-pool-account={provider.id} className="flex flex-wrap items-baseline gap-x-2 text-[12px] leading-4 text-ink-secondary">
              <span className="text-ink">{provider.name}</span>
              {provider.plan && <span className="rounded-full bg-ink/[0.05] px-1.5 text-[11px] leading-4">{provider.plan}</span>}
              {provider.ok
                ? <span className="tabular-nums">5h {remainingText(provider, "fiveHour")} · weekly {remainingText(provider, "weekly")}{provider.codexCredits ? " · credits" : ""}</span>
                : <span className="text-warning">{provider.error || "Could not read usage"}</span>}
            </div>
          ))}
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <span className="text-[11px] leading-4 text-ink-secondary">Load</span>
        <Select
          aria-label={`${pool.label} load preference`}
          data-agent-pool-load=""
          value={preference}
          onChange={(event) => onChange(normalizePreference(Number(event.target.value)))}
        >
          {POOL_PREFERENCES.map((entry) => (
            <option key={entry.value} value={entry.value}>{entry.label}</option>
          ))}
        </Select>
      </div>
    </div>
  );
}

/**
 * T3 Code's agent pooling in OpenMausBot's AI settings: every coding agent account lands in one
 * usage pool per provider, weighted by plan capacity, and the load balancer starts work on the
 * agent with the most headroom (weighted by the per-agent preference below).
 */
export function AgentPoolSettings() {
  const { report, loading, error, load } = usePlanUsage();
  const [preferences, setPreferences] = useState<Record<string, PoolPreference>>(() => loadPoolPreferences(browserStorage()));
  const pools = useMemo<AgentPool[]>(() => poolPlanUsage(report?.providers ?? []), [report]);
  const recommended = useMemo(() => recommendAgentPool(pools, preferences), [pools, preferences]);
  const change = (driver: string, preference: PoolPreference) => {
    setPreferences((previous) => {
      const next = { ...previous, [driver]: preference };
      savePoolPreferences(browserStorage(), next);
      return next;
    });
  };
  const busy = loading && report === null;
  return (
    <SettingsGroup
      block="agent-pool"
      label="Agent pool"
      description="Every coding agent account shares one pool, like T3 Code: usage is pooled per provider and weighted by plan capacity, and auto-routing starts on the agent with the most headroom."
      actions={
        <button
          type="button"
          data-agent-pool-refresh=""
          onClick={() => void load("manual")}
          disabled={loading}
          className="settings-quiet inline-flex cursor-pointer items-center gap-1.5 disabled:opacity-40"
        >
          {loading ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={13} aria-hidden="true" />}
          {loading ? "Checking…" : "Refresh"}
        </button>
      }
      footnote={error
        ? <span role="alert" className="text-danger">{error}</span>
        : "Usage comes from each agent's own CLI. The reading is refreshed automatically every few minutes; the reset clock above shows when the current pooled reading rolls over."}
    >
      <SettingsRows icons>
        {report === null && busy && <SettingsEmptyRow>Reading the usage of your coding agents…</SettingsEmptyRow>}
        {report !== null && pools.length === 0 && (
          <SettingsEmptyRow>No coding agent accounts yet. Connect Claude, Codex, Grok, OpenCode, Antigravity or Copilot in Providers above and its accounts join this pool.</SettingsEmptyRow>
        )}
        {pools.length > 0 && (
          <div
            data-agent-pool-auto={recommended?.driver ?? "none"}
            className={cn("flex min-h-11 flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-hairline/40 px-4 py-2.5 text-[13px] leading-[18px]", recommended ? "text-ink" : "text-ink-secondary")}
          >
            <StatusDot tone={recommended ? "success" : "warning"} />
            {recommended
              ? <><span className="font-medium">Auto now picks {recommended.label}</span><span className="text-ink-secondary">· {recommended.remainingPercent === null ? "usage is not reported yet, so it stays eligible at normal weight" : `${recommended.remainingPercent}% headroom left on its tightest pooled window`}</span></>
              : <span>Auto is waiting: every pooled agent is out of quota, not signed in, or set to Manual only.</span>}
          </div>
        )}
        {pools.map((pool) => (
          <PoolRow
            key={pool.driver}
            pool={pool}
            preference={normalizePreference(preferences[pool.driver])}
            best={recommended?.driver === pool.driver}
            onChange={(preference) => change(pool.driver, preference)}
          />
        ))}
      </SettingsRows>
    </SettingsGroup>
  );
}
