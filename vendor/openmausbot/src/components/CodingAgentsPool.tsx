import { useEffect, useMemo, useState } from "react";
import { Check, Loader2, RefreshCw, TriangleAlert } from "lucide-react";

import { approvalModeFor, modelSwitchNeedsAsk } from "../../shared/approval-mode";
import { limitLine, reportsUsage, useEngineLimits } from "@/lib/limit-resets";
import { api, currentTaskBot, type ModelSelection } from "@/state/store";
import { useStoreActions, useStoreSelector } from "@/state/store-select";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { ConfirmDialog } from "./ConfirmDialog";

interface OptionChoice { id: string; label: string }
interface LegacyOption { id: string; label: string; values: Array<{ value: string; label: string }> }
interface SelectDescriptor { id: string; label: string; type: "select"; options: OptionChoice[]; currentValue?: string; role?: "reasoning" | "mode" }
interface BooleanDescriptor { id: string; label: string; type: "boolean"; currentValue?: boolean; role?: "mode" }
type ModelOption = SelectDescriptor | BooleanDescriptor;
interface PooledModel {
  sourceId: string;
  instanceId: string;
  id: string;
  label: string;
  isDefault: boolean;
  blocked: string | null;
  options: LegacyOption[];
  /** One descriptor list for every agent: effort, fast mode, thinking, service tier, variant. */
  optionDescriptors?: ModelOption[];
}
interface AgentSource {
  adapterId: string;
  instanceId: string;
  driverKind: string;
  displayName: string;
  installed: boolean;
  signedIn: boolean | null;
  version?: string;
  install: string;
  auth: string;
  models: PooledModel[];
  blocked: string | null;
}
interface Pool { sources: AgentSource[]; models: PooledModel[]; ready: number }

interface PendingSwitch {
  selection: ModelSelection;
  model: string;
  agent: string;
  transition: string;
}

function optionDescriptorsFor(model: PooledModel): ModelOption[] {
  if (model.optionDescriptors?.length) return model.optionDescriptors;
  return model.options.map((option) => ({
    id: option.id,
    label: option.label,
    type: "select" as const,
    options: option.values.map((value) => ({ id: value.value, label: value.label })),
  }));
}

function stateLine(source: AgentSource): string {
  if (!source.installed) return "Not installed";
  if (source.signedIn === false) return "Installed, not signed in";
  if (source.blocked) return source.blocked;
  return "Ready";
}

function switchNote(transition: string, agent: string, model: string, botName: string): string {
  if (transition === "reuse") return `${botName} already uses ${model}.`;
  if (transition === "switch_model_in_session") return `${botName} now uses ${model}. The same agent picks it up in this conversation.`;
  if (transition === "restart_and_resume") return `${botName} now uses ${model} through ${agent}. It starts a fresh session on that account and carries the conversation so far.`;
  return `${botName} now uses ${model} through ${agent}. The new agent starts fresh with the conversation so far.`;
}

/** One pooled model list from every coding agent on this computer. A row only
 * offers what the adapter and engine reported, and Use asks the server what
 * the switch does before it changes the bot's conversation and default. */
export function CodingAgentsPool() {
  const { dispatch, refreshInstances } = useStoreActions();
  const bots = useStoreSelector((state) => state.bots);
  const instances = useStoreSelector((state) => state.instances);
  const limits = useEngineLimits();
  const ownerOrAdmin = useOwnerOrAdmin() === true;
  const visibleBots = useMemo(() => bots.filter((one) => !one.hidden), [bots]);
  const [pool, setPool] = useState<Pool | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [botId, setBotId] = useState<string>("");
  const [busy, setBusy] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [pendingSwitch, setPendingSwitch] = useState<PendingSwitch | null>(null);
  const [choices, setChoices] = useState<Record<string, Record<string, string | boolean>>>({});

  const bot = useMemo(() => visibleBots.find((one) => one.id === botId) ?? visibleBots[0], [visibleBots, botId]);
  const limitByEngine = useMemo(() => new Map(limits.map((limit) => [limit.engine, limit])), [limits]);

  const load = async (refresh = false) => {
    setError(null);
    if (refresh) setRefreshing(true);
    try {
      if (refresh) await Promise.resolve(refreshInstances?.()).catch(() => {});
      const answer = await api("/api/coding-agents") as Pool;
      setPool(answer);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (refresh) setRefreshing(false);
    }
  };

  useEffect(() => {
    void load();
    // Once on open: the list follows the engine snapshot, not a timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setChoice = (key: string, id: string, value: string | boolean | undefined) => {
    setChoices((prev) => {
      const next = { ...(prev[key] ?? {}) };
      if (value === undefined || value === "") delete next[id];
      else next[id] = value;
      return { ...prev, [key]: next };
    });
  };

  const applySwitch = (next: PendingSwitch, botIdToUse: string, threadId: string, resetApprovalToAsk = false) => {
    dispatch({
      type: "setModel",
      botId: botIdToUse,
      threadId,
      selection: next.selection,
      updateBotDefault: ownerOrAdmin,
      ...(resetApprovalToAsk ? { resetApprovalToAsk: true } : {}),
    });
    const targetBot = visibleBots.find((one) => one.id === botIdToUse);
    setNote(switchNote(next.transition, next.agent, next.model, targetBot?.name ?? "The bot"));
  };

  const use = async (source: AgentSource, model: PooledModel) => {
    if (!bot || busy || bot.busy) return;
    const key = `${model.instanceId}:${model.id}`;
    const choice = choices[key] ?? {};
    const options = Object.fromEntries(Object.entries(choice).filter(([, value]) => (typeof value === "string" ? value !== "" : true)));
    const target = {
      instanceId: model.instanceId,
      model: model.id,
      ...(Object.keys(options).length ? { options } : {}),
    };
    const threadId = bot.threadId;
    const currentTask = currentTaskBot(bot, threadId);
    setBusy(key);
    setError(null);
    setNote(null);
    try {
      const plan = await api("/api/coding-agents/plan", {
        method: "POST",
        body: JSON.stringify({ current: currentTask.modelSelection, target }),
      }) as { transition: { type: string; reason?: string }; target?: { instanceId: string; model: string; options?: Record<string, string | boolean> } };
      if (plan.transition.type === "reject") throw new Error(plan.transition.reason ?? "That agent cannot run a turn now. Nothing was switched.");
      // The bot's own model selection keeps effort and variant; other options are sent in the shared shape.
      const chosen = plan.target ?? target;
      const planOptions = chosen.options ?? options;
      const selection: ModelSelection = {
        instanceId: chosen.instanceId,
        model: chosen.model,
        ...(typeof planOptions.effort === "string" && planOptions.effort ? { effort: planOptions.effort as ModelSelection["effort"] } : {}),
        ...(typeof planOptions.variant === "string" && planOptions.variant ? { variant: planOptions.variant } : {}),
      };
      const currentDriver = instances.find((one) => one.instanceId === currentTask.modelSelection.instanceId)?.driverKind;
      const nextDriver = instances.find((one) => one.instanceId === model.instanceId)?.driverKind;
      const needsAsk = modelSwitchNeedsAsk(approvalModeFor(currentTask), currentDriver, nextDriver);
      const pending: PendingSwitch = { selection, model: model.label, agent: source.displayName, transition: plan.transition.type };
      if (needsAsk) {
        setPendingSwitch(pending);
        return;
      }
      applySwitch(pending, bot.id, threadId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <div className="flex items-start justify-between gap-3">
          <p className="text-[13px] leading-relaxed text-ink-secondary">
            Every coding agent installed on this computer, in one model list. It uses your own installed and signed-in agents, not a resold key. Each model offers the options its agent reported, and a switch carries the conversation so far. Usage, when an agent reports it, is shown once per signed-in account.
          </p>
          <button
            type="button"
            className="ui-button shrink-0"
            disabled={refreshing}
            aria-label="Refresh coding agents"
            onClick={() => load(true)}
          >
            <RefreshCw size={12} className={refreshing ? "animate-spin" : undefined} />
            Refresh
          </button>
        </div>
        {visibleBots.length > 1 && (
          <label className="mt-2 flex items-center gap-2 text-[12px] text-ink-secondary">
            Bot
            <select
              className="rounded-lg border border-hairline/40 bg-inset px-2 py-1 text-[12px] text-ink"
              value={bot?.id ?? ""}
              onChange={(event) => setBotId(event.target.value)}
            >
              {visibleBots.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
            </select>
          </label>
        )}
      </div>
      {error && (
        <p role="alert" className="flex gap-1.5 text-[12px] text-danger"><TriangleAlert size={13} className="mt-0.5 shrink-0" />{error}</p>
      )}
      {note && <p role="status" className="flex gap-1.5 text-[12px] text-success"><Check size={13} className="mt-0.5 shrink-0" />{note}</p>}
      {!pool && !error && <p className="flex items-center gap-2 text-[12px] text-ink-secondary"><Loader2 size={13} className="animate-spin" />Reading the coding agents…</p>}
      {pool?.sources.map((source) => {
        const limit = limitByEngine.get(source.instanceId);
        return (
          <div key={source.instanceId} data-coding-agent={source.instanceId} className="rounded-xl border border-hairline/40 p-3">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-[13px] font-medium text-ink">{source.displayName}</span>
              <span className="text-[12px] text-ink-secondary">{stateLine(source)}{source.version ? ` · ${source.version}` : ""}</span>
            </div>
            {limit && reportsUsage(limit) && (
              <p data-coding-agent-usage={source.instanceId} className="mt-1 text-[12px] text-ink-secondary">{limitLine(limit)}</p>
            )}
            {!source.installed && <p className="mt-1 text-[12px] text-ink-secondary">{source.install}</p>}
            {source.installed && source.signedIn === false && <p className="mt-1 text-[12px] text-ink-secondary">{source.auth}</p>}
            {source.models.length > 0 && (
              <ul className="mt-2 flex flex-col gap-1.5">
                {source.models.map((model) => {
                  const key = `${model.instanceId}:${model.id}`;
                  const choice = choices[key] ?? {};
                  const blocked = source.blocked ?? model.blocked;
                  const descriptors = optionDescriptorsFor(model);
                  return (
                    <li key={key} className="flex flex-wrap items-center gap-2 text-[12px]">
                      <span className="min-w-0 flex-1 truncate font-mono text-ink" title={model.id}>
                        {model.label}
                        {model.isDefault && <span className="ml-1.5 font-sans text-[11px] text-ink-tertiary">default</span>}
                      </span>
                      {descriptors.map((option) => option.type === "boolean" ? (
                        <label key={option.id} className="flex items-center gap-1 text-[12px] text-ink-secondary" title={option.label}>
                          <input
                            type="checkbox"
                            aria-label={`${model.label} ${option.label}`}
                            className="h-3.5 w-3.5 accent-current"
                            checked={choice[option.id] === true}
                            onChange={(event) => setChoice(key, option.id, event.target.checked ? true : undefined)}
                          />
                          {option.label}
                        </label>
                      ) : (
                        <select
                          key={option.id}
                          aria-label={`${model.label} ${option.label}`}
                          className="rounded-lg border border-hairline/40 bg-inset px-2 py-1 text-[12px] text-ink"
                          value={typeof choice[option.id] === "string" ? choice[option.id] as string : ""}
                          onChange={(event) => setChoice(key, option.id, event.target.value || undefined)}
                        >
                          <option value="">{`${option.label}: default`}</option>
                          {option.options.map((value) => (
                            <option key={value.id} value={value.id}>{value.label}</option>
                          ))}
                        </select>
                      ))}
                      <button
                        type="button"
                        className="ui-button"
                        disabled={!bot || Boolean(bot.busy) || blocked !== null || busy !== null}
                        title={blocked ?? (bot?.busy ? "Wait for the bot's current turn to finish." : undefined)}
                        onClick={() => void use(source, model)}
                      >
                        {busy === key ? <Loader2 size={12} className="animate-spin" /> : "Use"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {source.blocked && <p className="mt-2 text-[12px] text-ink-secondary">{source.blocked}</p>}
          </div>
        );
      })}
      {pool && pool.sources.length === 0 && (
        <p className="text-[13px] text-ink-secondary">No coding agent is set up yet. Add one under Providers above, then come back.</p>
      )}
      <ConfirmDialog
        open={pendingSwitch !== null}
        title="Change this bot's AI?"
        body={`Switching to ${pendingSwitch?.agent ?? ""} · ${pendingSwitch?.model ?? ""} changes the approval mode to Ask for this conversation so the new agent can run safely. The conversation so far is carried over.`}
        tone="neutral"
        confirmLabel="Switch and continue"
        onCancel={() => setPendingSwitch(null)}
        onConfirm={() => {
          if (!pendingSwitch || !bot || bot.busy) { setPendingSwitch(null); return; }
          applySwitch(pendingSwitch, bot.id, bot.threadId, true);
          setPendingSwitch(null);
        }}
      />
    </div>
  );
}
