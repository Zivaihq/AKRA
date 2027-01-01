// ACP session management: list this coding-agent provider's own local sessions
// on disk, with real logout and delete actions. White, square corners,
// MetalFx only on the main buttons (which here means the destructive
// Logout/Delete buttons wear the standard settings-quiet/danger styles).
import { useCallback, useEffect, useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { api } from "@/state/api";
import { SettingsEmptyRow, SettingsGroup, SettingsRows } from "./SettingsPrimitives";

interface AcpSession {
  sessionId: string;
  title?: string;
  cwd?: string;
  updatedAt?: number;
  provider?: string;
  instanceId: string;
  displayName?: string;
}

interface ProviderLike {
  instanceId: string;
  displayName: string;
}

function fmtTime(ms: number | undefined): string {
  if (!ms || !Number.isFinite(ms)) return "";
  const date = new Date(ms);
  return date.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function ProviderAcpSessions({ providers }: { providers: readonly ProviderLike[] }) {
  const [sessions, setSessions] = useState<readonly AcpSession[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    setNote(null);
    try {
      const answer = await api<{ sessions?: AcpSession[] }>("/api/coding-agents/acp/sessions");
      setSessions(Array.isArray(answer.sessions) ? answer.sessions : []);
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : String(cause));
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const act = async (instanceId: string, sessionId: string, action: "logout" | "delete") => {
    setBusy(`${instanceId}:${sessionId}:${action}`);
    setNote(null);
    try {
      const answer = await api<{ ok?: boolean; sessions?: AcpSession[] }>("/api/coding-agents/acp/sessions", {
        method: "POST",
        body: JSON.stringify({ action, instanceId, sessionId }),
      });
      if (answer && Array.isArray(answer.sessions)) setSessions(answer.sessions);
      else await load();
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };

  return (
    <SettingsGroup
      block="providers-acp-sessions"
      label="ACP sessions"
      description="Every coding agent's local sessions on this computer: the threads it can resume. List is read from each agent's own folder; Logout clears that agent's own credentials and Delete moves the session into an AKRA trash folder under the agent's data dir (reversible)."
      actions={
        <button
          type="button"
          className="settings-quiet inline-flex cursor-pointer items-center gap-1.5 disabled:opacity-40"
          disabled={busy === "refresh"}
          onClick={() => void load()}
        >
          {busy === "refresh" ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : null}
          Refresh
        </button>
      }
      footnote={note ? <span role="alert" className="text-danger">{note}</span> : sessions.length > 0 ? `${sessions.length} sessions across ${new Set(sessions.map((session) => session.instanceId)).size} agents.` : undefined}
    >
      <SettingsRows>
        {sessions.length === 0 && (
          <SettingsEmptyRow>
            {providers.length === 0 ? "No coding agent providers are set up yet." : "No ACP sessions found on disk yet."}
          </SettingsEmptyRow>
        )}
        {sessions.map((session) => {
          const key = `${session.instanceId}:${session.sessionId}`;
          const loggingOut = busy === `${key}:logout`;
          const deleting = busy === `${key}:delete`;
          return (
            <div
              key={key}
              data-acp-session={session.sessionId}
              data-acp-instance={session.instanceId}
              className="flex min-h-11 items-center justify-between gap-3 border-b border-hairline px-4 py-2 last:border-b-0"
            >
              <span className="flex min-w-0 flex-col">
                <span className="flex items-center gap-2 text-[13px] text-ink">
                  <span className="truncate font-medium">{session.title || session.sessionId}</span>
                  <span className="shrink-0 text-[11px] text-ink-secondary">{session.displayName || session.provider || session.instanceId}</span>
                </span>
                <span className="truncate text-[12px] text-ink-secondary">
                  {session.cwd ? `${session.cwd} · ` : ""}
                  {fmtTime(session.updatedAt)}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  className="settings-quiet ui-button"
                  data-acp-action="logout"
                  data-acp-instance={session.instanceId}
                  data-acp-session={session.sessionId}
                  disabled={busy !== null}
                  onClick={() => void act(session.instanceId, session.sessionId, "logout")}
                  title={`Sign ${session.title || session.sessionId} out`}
                >
                  {loggingOut ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : null}
                  {loggingOut ? "Signing out…" : "Logout"}
                </button>
                <button
                  type="button"
                  className="settings-quiet ui-button text-danger"
                  data-acp-action="delete"
                  data-acp-instance={session.instanceId}
                  data-acp-session={session.sessionId}
                  disabled={busy !== null}
                  onClick={() => void act(session.instanceId, session.sessionId, "delete")}
                  title={`Move ${session.title || session.sessionId} to the agent's AKRA trash folder`}
                >
                  {deleting ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Trash2 size={13} aria-hidden="true" />}
                  {deleting ? "Deleting…" : "Delete"}
                </button>
              </span>
            </div>
          );
        })}
      </SettingsRows>
    </SettingsGroup>
  );
}
