import { useEffect, useMemo, useState } from "react";
import { Check, Loader2, TriangleAlert } from "lucide-react";

import { api, type ModelSelection } from "@/state/store";
import { useStoreActions, useStoreSelector } from "@/state/store-select";

interface Option { id: "effort" | "variant"; label: string; values: string[] }
interface PooledModel { sourceId: string; instanceId: string; id: string; label: string; options: Option[] }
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
interface Pool { sources: AgentSource[]; models: PooledModel[]; ready: number; usage: null }

const EFFORT_VALUE: Record<string, string> = { Fast: "low", Balanced: "medium", Deep: "high", "Extra deep": "xhigh" };

function stateLine(source: AgentSource): string {
  if (!source.installed) return "Not installed";
  if (source.signedIn === false) return "Installed, not signed in";
  if (source.blocked) return source.blocked;
  return "Ready";
}

/** One pooled model list from every coding agent on this computer. A row only
 * offers what the engine reported it supports, and Use asks the server what the
 * switch does before it changes the bot's model. */
export function CodingAgentsPool() {
  const { dispatch, refreshInstances } = useStoreActions();
  const bots = useStoreSelector((state) => state.bots);
  const [pool, setPool] = useState<Pool | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [botId, setBotId] = useState<string>("");
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [choices, setChoices] = useState<Record<string, { effort?: string; variant?: string }>>({});

  const bot = useMemo(() => bots.find((one) => one.id === botId) ?? bots[0], [bots, botId]);

  const load = () => {
    api("/api/coding-agents")
      .then((answer: Pool) => setPool(answer))
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)));
  };

  useEffect(() => {
    load();
    void Promise.resolve(refreshInstances?.()).catch(() => {});
    // Once on open: the list follows the engine snapshot, not a timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const use = async (model: PooledModel) => {
    if (!bot || busy) return;
    const choice = choices[`${model.instanceId}:${model.id}`] ?? {};
    const target = { instanceId: model.instanceId, model: model.id, ...choice };
    setBusy(`${model.instanceId}:${model.id}`);
    setError(null);
    setNote(null);
    try {
      const plan = await api("/api/coding-agents/plan", {
        method: "POST",
        body: JSON.stringify({ current: bot.modelSelection, target }),
      }) as { transition: { type: string } };
      if (plan.transition.type === "reject") throw new Error("That agent cannot run a turn now. Nothing was switched.");
      const selection: ModelSelection = {
        instanceId: model.instanceId,
        model: model.id,
        ...(choice.effort ? { effort: choice.effort as ModelSelection["effort"] } : {}),
        ...(choice.variant ? { variant: choice.variant } : {}),
      };
      dispatch({ type: "setModel", botId: bot.id, selection, updateBotDefault: true });
      setNote(plan.transition.type === "switch_model_in_session"
        ? `${bot.name} now uses ${model.label}. Its next message runs on it.`
        : `${bot.name} now uses ${model.label}. The new agent starts fresh with the conversation context.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-[13px] leading-relaxed text-ink-secondary">
          Every coding agent installed on this computer, in one model list. It uses your own installed and signed-in agents, not a resold key.
        </p>
        {bots.length > 1 && (
          <label className="mt-2 flex items-center gap-2 text-[12px] text-ink-secondary">
            Bot
            <select
              className="rounded-lg border border-hairline/40 bg-inset px-2 py-1 text-[12px] text-ink"
              value={bot?.id ?? ""}
              onChange={(event) => setBotId(event.target.value)}
            >
              {bots.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
            </select>
          </label>
        )}
      </div>
      {error && (
        <p role="alert" className="flex gap-1.5 text-[12px] text-danger"><TriangleAlert size={13} className="mt-0.5 shrink-0" />{error}</p>
      )}
      {note && <p role="status" className="flex gap-1.5 text-[12px] text-success"><Check size={13} className="mt-0.5 shrink-0" />{note}</p>}
      {!pool && !error && <p className="flex items-center gap-2 text-[12px] text-ink-secondary"><Loader2 size={13} className="animate-spin" />Reading the coding agents…</p>}
      {pool?.sources.map((source) => (
        <div key={source.instanceId} data-coding-agent={source.instanceId} className="rounded-xl border border-hairline/40 p-3">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-[13px] font-medium text-ink">{source.displayName}</span>
            <span className="text-[12px] text-ink-secondary">{stateLine(source)}{source.version ? ` · ${source.version}` : ""}</span>
          </div>
          {!source.installed && <p className="mt-1 text-[12px] text-ink-secondary">{source.install}</p>}
          {source.installed && source.signedIn === false && <p className="mt-1 text-[12px] text-ink-secondary">{source.auth}</p>}
          {source.models.length > 0 && (
            <ul className="mt-2 flex flex-col gap-1.5">
              {source.models.map((model) => {
                const key = `${model.instanceId}:${model.id}`;
                const choice = choices[key] ?? {};
                return (
                  <li key={key} className="flex flex-wrap items-center gap-2 text-[12px]">
                    <span className="min-w-0 flex-1 truncate font-mono text-ink">{model.label}</span>
                    {model.options.map((option) => (
                      <select
                        key={option.id}
                        aria-label={`${model.label} ${option.label}`}
                        className="rounded-lg border border-hairline/40 bg-inset px-2 py-1 text-[12px] text-ink"
                        value={choice[option.id] ?? ""}
                        onChange={(event) => setChoices((prev) => ({
                          ...prev,
                          [key]: { ...prev[key], [option.id]: event.target.value || undefined },
                        }))}
                      >
                        <option value="">{`${option.label}: default`}</option>
                        {option.values.map((value) => (
                          <option key={value} value={option.id === "effort" ? (EFFORT_VALUE[value] ?? value) : value}>{value}</option>
                        ))}
                      </select>
                    ))}
                    <button
                      type="button"
                      className="ui-button"
                      disabled={!bot || source.blocked !== null || busy !== null}
                      onClick={() => void use(model)}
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
      ))}
      {pool && pool.sources.length === 0 && (
        <p className="text-[13px] text-ink-secondary">No coding agent is set up yet. Add one under Providers above, then come back.</p>
      )}
    </div>
  );
}
