// The one provider surface in OpenMausBot settings: the coding-agent provider
// layer (the t3-style adapters) and FreeLLMAPI for API keys/models. Every row
// is read from the live server state; no provider list is copied here.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, ChevronRight, Loader2, Plus, RefreshCw, Trash2 } from "lucide-react";
import { api } from "@/state/api";
import { cn } from "@/lib/cn";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { SETTINGS_INPUT, SettingsEmptyRow, SettingsField, SettingsGroup, SettingsRows, StatusDot } from "./SettingsPrimitives";
import { BotAvatar } from "./Avatar";
import { ProviderAcpSessions } from "./ProviderAcpSessions";
import { ProviderSignInDialog } from "./ProviderSignInDialog";

interface ModelOption {
  id: string;
  label: string;
  type: "select" | "boolean";
  options?: Array<{ id: string; label: string }>;
  role?: "reasoning" | "mode";
}

interface ProviderModel {
  id: string;
  label: string;
  isDefault: boolean;
  blocked: string | null;
  optionDescriptors: ModelOption[];
}

interface ProviderInstance {
  instanceId: string;
  driverKind: string;
  adapterId: string;
  displayName: string;
  /** The engine row's own label, when it names a second account of the same provider. */
  accountName: string | null;
  accentColor: string | null;
  enabled: boolean;
  hidden: boolean;
  state: "ready" | "signed-out" | "unavailable" | "disabled" | "restricted" | "hidden";
  authenticated: boolean | null;
  account: { email?: string; method?: string } | null;
  version: string | null;
  reason: string | null;
  warning: string | null;
  models: ProviderModel[];
  environment: Record<string, string>;
  config: Record<string, unknown>;
  supportsMultipleInstances: boolean;
  install: Record<string, unknown>;
  authentication: Record<string, unknown>;
}

interface ProviderDriver {
  adapterId: string;
  driverKind: string;
  driverKinds: string[];
  displayName: string;
  accentColor: string | null;
  supportsMultipleInstances: boolean;
  hasDefaultInstance: boolean;
  install: string;
  auth: string;
  access: string;
  configFields: Array<{ id: string; label: string; kind: "string" | "boolean"; required?: boolean }>;
}

interface ProvidersAnswer {
  schemaVersion: number;
  drivers: ProviderDriver[];
  instances: ProviderInstance[];
  acp: { clientVersion: string; suggestions: Array<{ id: string; name: string; command: string; note: string }> };
  counts: { total: number; visible: number; ready: number; needsSignIn: number };
  updatedAt: string;
}

interface UsageRow {
  id: string;
  name: string;
  driver: string;
  ok: boolean;
  error: string | null;
}

const ACCENTS = ["#d97757", "#2563eb", "#7c3aed", "#059669", "#d97706", "#dc2626", "#0891b2", "#64748b"];

const STATE_TEXT: Record<ProviderInstance["state"], string> = {
  ready: "Connected",
  "signed-out": "Needs sign-in",
  unavailable: "Not installed / unavailable",
  disabled: "Turned off",
  restricted: "Restricted",
  hidden: "Hidden",
};

function stateTone(state: ProviderInstance["state"]): "success" | "warning" | null {
  if (state === "ready") return "success";
  if (state === "signed-out" || state === "unavailable" || state === "restricted") return "warning";
  return null;
}

function esc(text: string): string { return text.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[ch] as string)); }

export function ProvidersSettings() {
  const owner = useOwnerOrAdmin() !== false;
  const [data, setData] = useState<ProvidersAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [addDriver, setAddDriver] = useState("");
  const [addName, setAddName] = useState("");
  const [addId, setAddId] = useState("");
  const [addNote, setAddNote] = useState<string | null>(null);
  const [envOpen, setEnvOpen] = useState(false);
  const [envDraft, setEnvDraft] = useState<Record<string, string>>({});
  const [usage, setUsage] = useState<UsageRow[] | null>(null);
  const [usageError, setUsageError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [signInFor, setSignInFor] = useState<ProviderInstance | null>(null);

  const load = useCallback(async (refresh = false) => {
    setError(null);
    if (refresh) setBusy("refresh");
    try {
      const answer = await api<ProvidersAnswer>("/api/coding-agents/providers");
      setData(answer);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (refresh) setBusy(null);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!data) return;
    setUsageError(null);
    void api<{ usage: UsageRow[] }>("/api/coding-agents/usage")
      .then((answer) => setUsage(Array.isArray(answer.usage) ? answer.usage : []))
      .catch((cause) => {
        setUsage(null);
        setUsageError(cause instanceof Error ? cause.message : String(cause));
      });
  }, [data]);

  const visible = useMemo(() => (data?.instances ?? []).filter((one) => !one.hidden), [data]);
  const hidden = useMemo(() => (data?.instances ?? []).filter((one) => one.hidden), [data]);

  const act = async (instanceId: string, action: string, body?: Record<string, unknown>) => {
    setBusy(`${instanceId}:${action}`);
    setNote(null);
    try {
      await api(`/api/coding-agents/providers/instances/${encodeURIComponent(instanceId)}/${action}`, { method: "POST", body: JSON.stringify(body ?? {}) });
      if (action === "refresh") await api("/api/coding-agents/refresh", { method: "POST", body: JSON.stringify({}) }).catch(() => {});
      await load();
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };

  const patch = async (instanceId: string, body: Record<string, unknown>) => {
    setBusy(`${instanceId}:patch`);
    setNote(null);
    try {
      await api(`/api/coding-agents/providers/instances/${encodeURIComponent(instanceId)}`, { method: "PATCH", body: JSON.stringify(body) });
      await load();
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (instanceId: string) => {
    setBusy(`${instanceId}:remove`);
    setNote(null);
    try {
      await api(`/api/coding-agents/providers/instances/${encodeURIComponent(instanceId)}`, { method: "DELETE" });
      await load();
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };

  const add = async () => {
    const driver = data?.drivers.find((one) => one.driverKind === addDriver);
    if (!driver) { setAddNote("Choose an agent first."); return; }
    setBusy("add");
    setAddNote(null);
    try {
      await api("/api/coding-agents/providers/instances", { method: "POST", body: JSON.stringify({ driverKind: driver.driverKind, instanceId: addId.trim() || undefined, displayName: addName.trim() || undefined }) });
      setAdding(false);
      setAddDriver("");
      setAddName("");
      setAddId("");
      await load();
    } catch (cause) {
      setAddNote(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };

  const addCustomAcp = async () => {
    setBusy("add-acp");
    setAddNote(null);
    try {
      await api("/api/coding-agents/providers/instances", { method: "POST", body: JSON.stringify({ driverKind: "customAcp", displayName: addName.trim() || "Custom ACP agent", config: addDriver ? { command: addDriver } : {} }) });
      setAddName("");
      setAddDriver("");
      setAdding(false);
      await load();
    } catch (cause) {
      setAddNote(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };

  const toggleOpen = (instanceId: string) => {
    setOpen((current) => (current === instanceId ? null : instanceId));
    setNote(null);
  };

  const openEnv = (instance: ProviderInstance) => {
    setEnvOpen((current) => !current);
    setEnvDraft({ ...(instance.environment ?? {}) });
  };

  const usageById = useMemo(() => new Map((usage ?? []).map((row) => [row.id, row])), [usage]);

  return (
    <div data-providers-settings="" className="flex flex-col gap-6">
      <SettingsGroup
        block="providers-settings"
        label="Coding agents — providers"
        description="Every coding agent on this computer through one provider layer: connect an account, pick a model with its options, and drive it from bots. API keys live in FreeLLMAPI below."
        actions={<>
          <button type="button" data-providers-add="" className="settings-quiet inline-flex cursor-pointer items-center gap-1.5" onClick={() => { setAdding((v) => !v); setAddNote(null); }}>
            <Plus size={13} aria-hidden="true" /> Add provider
          </button>
          <button type="button" data-providers-refresh="" className="settings-quiet inline-flex cursor-pointer items-center gap-1.5 disabled:opacity-40" disabled={busy !== null} onClick={() => void load(true)}>
            {busy === "refresh" ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={13} aria-hidden="true" />}
            {busy === "refresh" ? "Refreshing…" : "Refresh"}
          </button>
        </>}
        footnote={error
          ? <span role="alert" className="text-danger">{error}</span>
          : data ? `${data.counts.visible} providers · ${data.counts.ready} connected · ${data.counts.needsSignIn} need sign-in` : undefined}
      >
        <SettingsRows>
          {adding && (
            <div data-providers-add-form="" className="flex flex-col gap-3 border-b border-hairline px-4 py-3">
              <div className="flex flex-wrap items-end gap-3">
                <SettingsField label="Agent">
                  <select className={SETTINGS_INPUT} value={addDriver} onChange={(e) => setAddDriver(e.target.value)} aria-label="Agent">
                    <option value="">Choose an agent…</option>
                    {(data?.drivers ?? []).map((driver) => (
                      <option key={driver.driverKind} value={driver.driverKind}>{driver.displayName}</option>
                    ))}
                    <option value="__customAcp">Custom ACP agent (command)</option>
                  </select>
                </SettingsField>
                <SettingsField label="Name (optional)">
                  <input className={SETTINGS_INPUT} value={addName} onChange={(e) => setAddName(e.target.value)} placeholder="Work account, personal…" aria-label="Provider name" />
                </SettingsField>
                {addDriver !== "__customAcp" && (
                  <SettingsField label="Instance id (optional)">
                    <input className={SETTINGS_INPUT} value={addId} onChange={(e) => setAddId(e.target.value)} placeholder="auto" aria-label="Instance id" />
                  </SettingsField>
                )}
              </div>
              {addDriver === "__customAcp" && (
                <SettingsField label="Command" hint="The ACP agent's local command. It runs directly, with no shell expansion.">
                  <input className={SETTINGS_INPUT} value={addId} onChange={(e) => setAddId(e.target.value)} placeholder="gemini --experimental-acp" aria-label="ACP command" />
                </SettingsField>
              )}
              <div className="flex items-center gap-2">
                <button type="button" className="ui-button ui-button-primary" disabled={busy !== null} onClick={() => void (addDriver === "__customAcp" ? addCustomAcp() : add())}>
                  {busy === "add" || busy === "add-acp" ? "Adding…" : "Add provider"}
                </button>
                <button type="button" className="settings-quiet ui-button" onClick={() => setAdding(false)}>Cancel</button>
              </div>
              {addNote && <div role="alert" className="text-[12px] text-danger">{addNote}</div>}
            </div>
          )}
          {!data && !error && <SettingsEmptyRow>Reading providers from this computer…</SettingsEmptyRow>}
          {data && visible.length === 0 && <SettingsEmptyRow>No coding agent is set up yet. Add one with Add provider.</SettingsEmptyRow>}
          {visible.map((instance) => {
            const isOpen = open === instance.instanceId;
            // Create a minimal bot object for the avatar
            const botForAvatar = {
              name: instance.displayName,
              color: "green" as const,
              driverKind: instance.driverKind,
              id: instance.instanceId,
              mascotBody: null,
              mascotFaceColor: null,
              mascotBodyColor: null,
              mascotMaterial: null,
              avatarUrl: null,
              avatarCrop: "circle" as const,
              avatarZoom: 1,
              avatarFocusX: 0.5,
              avatarFocusY: 0.5,
              modelSelection: { instanceId: instance.instanceId },
              agentState: instance.state === "ready" ? { availability: "available", authenticated: true } : instance.state === "signed-out" ? { availability: "unavailable", authenticated: false } : undefined,
            };
            return (
              <div key={instance.instanceId} data-provider-instance={instance.instanceId} data-provider-state={instance.state} className="border-b border-hairline last:border-b-0">
                <button type="button" className="flex min-h-16 w-full cursor-pointer items-center gap-3 px-4 py-3 text-left" aria-expanded={isOpen} onClick={() => toggleOpen(instance.instanceId)}>
                  <BotAvatar bot={botForAvatar} size={32} label={instance.displayName} readable={true} />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate text-[14px] leading-5 text-ink">
                      {instance.displayName}
                      {instance.accountName && <span className="text-ink-secondary"> · {instance.accountName}</span>}
                    </span>
                    <span className="whitespace-normal break-words text-[13px] leading-[18px] text-ink-secondary">
                      <StatusDot tone={stateTone(instance.state)} />
                      {STATE_TEXT[instance.state]}
                      {instance.account?.email ? ` · ${instance.account.email}` : ""}
                      {instance.version ? ` · ${/^\d/.test(instance.version) ? `v${instance.version}` : instance.version}` : ""}
                      {instance.models.length ? ` · ${instance.models.length} models` : ""}
                    </span>
                  </span>
                  {isOpen ? <ChevronDown size={15} aria-hidden="true" className="shrink-0 text-ink-secondary" /> : <ChevronRight size={15} aria-hidden="true" className="shrink-0 text-ink-secondary" />}
                </button>
                {isOpen && (
                  <div data-provider-detail={instance.instanceId} className="flex flex-col gap-4 px-4 pb-4 pt-1 pl-14">
                    {instance.reason && <p className="text-[12px] leading-4 text-ink-secondary">{instance.reason}</p>}
                    {instance.warning && <p className="text-[12px] leading-4 text-warning">{instance.warning}</p>}

                    {/* Setup and authentication */}
                    <section className="flex flex-col gap-2" data-provider-section="auth">
                      <h4 className="text-[12px] font-medium text-ink-secondary">Setup &amp; authentication</h4>
                      <p className="text-[12px] leading-4 text-ink-secondary">{String(instance.install.instructions ?? instance.authentication.instructions ?? "") || "Sign in and check the agent's own installation."}</p>
                      <div className="flex flex-wrap items-center gap-2">
                        <button type="button" data-provider-action="check" className="ui-button ui-button-primary" disabled={busy !== null} onClick={() => void act(instance.instanceId, "refresh")}>
                          {busy === `${instance.instanceId}:refresh` ? "Checking…" : instance.state === "ready" ? "Check again" : "Refresh status"}
                        </button>
                        {instance.state !== "ready" && (
                          <button type="button" data-provider-action="sign-in" className="ui-button ui-button-primary" disabled={busy !== null} onClick={() => setSignInFor(instance)}>
                            Sign in
                          </button>
                        )}
                        {instance.authenticated === true && (
                          <button type="button" data-provider-action="sign-out" className="settings-quiet ui-button" disabled={busy !== null} onClick={() => void act(instance.instanceId, "sign-out")}>
                            Sign out
                          </button>
                        )}
                        {instance.state === "unavailable" && (
                          <button type="button" data-provider-action="install" className="ui-button ui-button-primary" disabled={busy !== null} onClick={() => void act(instance.instanceId, "install")}>
                            {busy === `${instance.instanceId}:install` ? "Installing…" : "Install CLI"}
                          </button>
                        )}
                      </div>
                      <p className="text-[12px] leading-4 text-ink-secondary">Sign-in routing: {String(instance.authentication.method ?? (instance.state === "ready" ? "signed in" : "sign in with the agent's own CLI or browser flow"))}</p>
                    </section>

                    {/* Models and their options */}
                    <section className="flex flex-col gap-2" data-provider-section="models">
                      <h4 className="text-[12px] font-medium text-ink-secondary">Models &amp; options</h4>
                      {instance.models.length === 0 ? (
                        <p className="text-[12px] leading-4 text-ink-secondary">This provider reported no models yet. Refresh status to read its catalog.</p>
                      ) : (
                        <div className="flex flex-col gap-1">
                          {instance.models.map((model) => (
                            <details key={model.id} className="rounded-[6px] bg-ink/[0.03] px-2.5 py-1.5">
                              <summary className="flex cursor-pointer items-center gap-2 text-[13px] text-ink">
                                {model.isDefault && <Check size={13} aria-hidden="true" className="text-success" />}
                                <span className="truncate">{model.label}</span>
                                {model.blocked && <span className="text-[11px] text-danger">({model.blocked})</span>}
                                {model.optionDescriptors.length > 0 && <span className="ml-auto text-[11px] text-ink-secondary">{model.optionDescriptors.map((d) => d.label ?? d.id).join(" · ")}</span>}
                              </summary>
                              {model.optionDescriptors.length > 0 && (
                                <div className="flex flex-col gap-1.5 pt-2">
                                  {model.optionDescriptors.map((opt) => (
                                    <div key={opt.id} className="flex items-center gap-2 text-[12px] text-ink-secondary">
                                      <span className="w-28 shrink-0">{String((opt as { label?: string }).label ?? opt.id)}</span>
                                      {opt.type === "boolean" ? (
                                        <span>On / Off</span>
                                      ) : (
                                        <span className="flex flex-wrap gap-1">
                                          {(opt.options ?? []).map((choice) => (
                                            <span key={choice.id} className="rounded bg-ink/[0.06] px-1.5 py-0.5 text-[11px] text-ink">{choice.label}</span>
                                          ))}
                                        </span>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </details>
                          ))}
                        </div>
                      )}
                    </section>

                    {/* Accent colour */}
                    <section className="flex flex-col gap-2" data-provider-section="accent">
                      <h4 className="text-[12px] font-medium text-ink-secondary">Accent colour</h4>
                      <div className="flex flex-wrap gap-1.5">
                        {ACCENTS.map((color) => (
                          <button
                            key={color}
                            type="button"
                            aria-label={`Accent ${color}`}
                            aria-pressed={instance.accentColor === color}
                            className={cn("size-6 cursor-pointer rounded-full border-2", instance.accentColor === color ? "border-ink" : "border-transparent")}
                            style={{ background: color }}
                            onClick={() => void patch(instance.instanceId, { accentColor: color })}
                          />
                        ))}
                      </div>
                    </section>

                    {/* Provider settings form */}
                    <section className="flex flex-col gap-2" data-provider-section="settings">
                      <h4 className="text-[12px] font-medium text-ink-secondary">Provider settings</h4>
                      <SettingsField label="Display name">
                        <input
                          className={SETTINGS_INPUT}
                          defaultValue={instance.displayName}
                          aria-label="Display name"
                          onBlur={(e) => { const next = e.target.value.trim(); if (next && next !== instance.displayName) void patch(instance.instanceId, { displayName: next }); }}
                        />
                      </SettingsField>
                      <label className="flex items-center gap-2 text-[13px] text-ink">
                        <input type="checkbox" checked={instance.enabled} onChange={(e) => void patch(instance.instanceId, { enabled: e.target.checked })} />
                        Enabled for bots
                      </label>
                    </section>

                    {/* Environment */}
                    <section className="flex flex-col gap-2" data-provider-section="environment">
                      <button type="button" className="flex items-center gap-1.5 text-left text-[12px] font-medium text-ink-secondary" onClick={() => openEnv(instance)}>
                        {envOpen ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />}
                        Environment ({Object.keys(instance.environment).length})
                      </button>
                      {envOpen && (
                        <div className="flex flex-col gap-2">
                          {Object.entries(envDraft).map(([key, value]) => (
                            <div key={key} className="flex items-center gap-2">
                              <input className={SETTINGS_INPUT} defaultValue={key} aria-label="Variable name" onBlur={(e) => { const k = e.target.value.trim(); if (k && k !== key) { setEnvDraft((prev) => { const next = { ...prev }; delete next[key]; next[k] = value; return next; }); } }} />
                              <input className={SETTINGS_INPUT} defaultValue={value} aria-label="Variable value" onBlur={(e) => setEnvDraft((prev) => ({ ...prev, [key]: e.target.value }))} />
                              <button type="button" className="settings-quiet ui-button" aria-label={`Remove ${key}`} onClick={() => setEnvDraft((prev) => { const next = { ...prev }; delete next[key]; return next; })}><Trash2 size={13} aria-hidden="true" /></button>
                            </div>
                          ))}
                          <div className="flex items-center gap-2">
                            <button type="button" className="settings-quiet ui-button" onClick={() => setEnvDraft((prev) => ({ ...prev, [`NEW_VAR_${Object.keys(prev).length + 1}`]: "" }))}>Add variable</button>
                            <button type="button" className="ui-button ui-button-primary" disabled={busy !== null} onClick={() => void patch(instance.instanceId, { environment: envDraft })}>Save environment</button>
                          </div>
                        </div>
                      )}
                    </section>

                    {/* Usage */}
                    <section className="flex flex-col gap-1" data-provider-section="usage">
                      <h4 className="text-[12px] font-medium text-ink-secondary">Usage limits</h4>
                      {usageById.get(instance.instanceId) ? (
                        <p className="text-[12px] leading-4 text-ink-secondary">
                          {usageById.get(instance.instanceId)!.ok ? "Plan usage reported by its CLI." : usageById.get(instance.instanceId)!.error || "Usage is not reported."}
                        </p>
                      ) : (
                        <p className="text-[12px] leading-4 text-ink-secondary">Usage appears here once this agent reports its plan windows.</p>
                      )}
                    </section>

                    {/* Remove */}
                    {owner && (
                      <section className="flex items-center gap-2">
                        <button type="button" className="settings-quiet text-danger" disabled={busy !== null} onClick={() => void remove(instance.instanceId)}>
                          {busy === `${instance.instanceId}:remove` ? "Removing…" : "Remove provider"}
                        </button>
                      </section>
                    )}
                    {note && <div role="alert" className="text-[12px] text-danger">{note}</div>}
                  </div>
                )}
              </div>
            );
          })}
        </SettingsRows>
        {hidden.length > 0 && (
          <details className="mt-2 text-[12px] text-ink-secondary">
            <summary className="cursor-pointer">{hidden.length} retired legacy rows (not shown as providers)</summary>
            <ul className="mt-1 space-y-0.5">
              {hidden.map((one) => <li key={one.instanceId}>{one.displayName} — {STATE_TEXT[one.state]}</li>)}
            </ul>
          </details>
        )}
      </SettingsGroup>

      {/* Usage limits and sources */}
      <SettingsGroup block="providers-usage" label="Usage limits" description="Plan windows reported by the connected coding agents, pooled across accounts.">
        <SettingsRows>
          {usageError && <div role="alert" className="border-b border-hairline px-4 py-2 text-[12px] text-danger">Usage limits could not be loaded: {usageError}</div>}
          {!usageError && (usage ?? []).length === 0 && <SettingsEmptyRow>No usage limits reported yet.</SettingsEmptyRow>}
          {(usage ?? []).map((row) => (
            <div key={row.id} className="flex min-h-11 items-center justify-between gap-3 px-4 py-2 text-[13px]">
              <span className="flex items-center gap-2 text-ink"><StatusDot tone={row.ok ? "success" : "warning"} />{row.name}</span>
              <span className="truncate text-[12px] text-ink-secondary">{row.ok ? "reported" : row.error || "unavailable"}</span>
            </div>
          ))}
        </SettingsRows>
      </SettingsGroup>

      {/* ACP registry search */}
      <SettingsGroup block="providers-acp" label="ACP agents" description="Add any ACP agent by command. Search the known agents, or type your own command above in Add provider.">
        <SettingsRows>
          {(data?.acp.suggestions ?? []).map((entry) => (
            <div key={entry.id} className="flex min-h-11 items-center justify-between gap-3 px-4 py-2 text-[13px]">
              <span className="flex min-w-0 flex-col"><span className="text-ink">{entry.name}</span><span className="whitespace-normal break-words text-[12px] text-ink-secondary">{entry.note}</span></span>
              <code className="shrink-0 rounded bg-ink/[0.05] px-1.5 py-0.5 font-mono text-[11px] text-ink">{entry.command}</code>
            </div>
          ))}
        </SettingsRows>
      </SettingsGroup>

      {/* ACP session management: every coding agent's local sessions, with real Logout and Delete actions. */}
      <ProviderAcpSessions providers={(data?.instances ?? []).filter((one) => !one.hidden)} />
      <span className="sr-only" data-providers-escaped="">{esc("")}</span>
      {signInFor && (
        <ProviderSignInDialog
          key={signInFor.instanceId}
          instanceId={signInFor.instanceId}
          displayName={signInFor.displayName}
          authenticationMethod={typeof signInFor.authentication.method === "string" ? signInFor.authentication.method : null}
          onClose={() => setSignInFor(null)}
          onDone={() => {
            setSignInFor(null);
            void load();
            void api("/api/coding-agents/refresh", { method: "POST", body: JSON.stringify({}) }).catch(() => {});
          }}
        />
      )}
    </div>
  );
}
