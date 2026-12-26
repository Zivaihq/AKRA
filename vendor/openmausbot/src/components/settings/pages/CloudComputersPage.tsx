import { useEffect, useMemo, useState } from "react";
import { Check, ExternalLink, Loader2, Play, Plug, Square, Terminal } from "lucide-react";
import { api } from "@/state/store";
import { t } from "@/lib/i18n";

interface LastTest {
  ok: boolean;
  detail: string;
  tested: boolean;
  at: number;
}

interface Machine {
  id: string;
  shell: "http" | "ssh" | "none";
  ssh?: string;
  browserUrl?: string;
}

interface Row {
  id: string;
  name: string;
  freeTier: string;
  offer: string;
  cardRequired: boolean;
  access: "API key" | "CLI";
  features: string[];
  pricing: string;
  docs: string;
  group: "sandbox" | "cli-ssh" | "browser";
  cli?: { bin: string; login: string };
  connected: boolean;
  masked: string;
  guide: string[];
  lastTest: LastTest | null;
  tested: boolean;
  machine: Machine | null;
}

const GROUPS = ["all", "sandbox", "cli-ssh", "browser"] as const;

const GROUP_LABEL: Record<(typeof GROUPS)[number], string> = {
  all: "All providers",
  sandbox: "Sandbox APIs",
  "cli-ssh": "CLI + SSH",
  browser: "Browsers",
};

function Badge({ tone, children }: { tone: "good" | "quiet" | "warn"; children: React.ReactNode }) {
  const classes = tone === "good"
    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
    : tone === "warn"
      ? "bg-amber-500/10 text-amber-700 dark:text-amber-400"
      : "bg-ink/[0.06] text-ink-secondary";
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${classes}`}>{children}</span>;
}

export function CloudComputersPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [selected, setSelected] = useState<string>("");
  const [group, setGroup] = useState<(typeof GROUPS)[number]>("all");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [command, setCommand] = useState("echo hello");
  const [output, setOutput] = useState("");
  const [ssh, setSsh] = useState("");
  const [filePath, setFilePath] = useState("/tmp/akra.txt");
  const [fileNote, setFileNote] = useState("");
  const [outputIsError, setOutputIsError] = useState(false);

  const load = async () => {
    try {
      const answer = await api<{ providers: Row[] }>("/api/cloud-computers");
      setRows(answer.providers);
      setSelected((current) => current || answer.providers[0]?.id || "");
    } catch (error) {
      setMessage((error as Error).message);
    }
  };

  useEffect(() => { void load(); }, []);

  const row = rows.find((one) => one.id === selected);
  const shown = useMemo(() => (group === "all" ? rows : rows.filter((one) => one.group === group)), [rows, group]);

  const post = async (action: string, body: Record<string, unknown> = {}) => {
    if (!row) return null;
    setBusy(action);
    setMessage("");
    try {
      const answer = await api<Record<string, unknown>>(`/api/cloud-computers/${action}`, {
        method: "POST",
        body: JSON.stringify({ id: row.id, ...body }),
      });
      if (typeof answer.error === "string") setMessage(answer.error);
      else if (typeof answer.detail === "string") setMessage(answer.detail);
      await load();
      return answer;
    } catch (error) {
      setMessage((error as Error).message);
      return null;
    } finally {
      setBusy("");
    }
  };

  const runCommand = async () => {
    const answer = await post("exec", { command });
    if (!answer) return;
    if (typeof answer.code === "number") {
      const stdout = typeof answer.stdout === "string" ? answer.stdout : "";
      const stderr = typeof answer.stderr === "string" ? answer.stderr : "";
      const body = [stdout, stderr ? `[stderr]\n${stderr}` : ""].filter(Boolean).join("\n");
      setOutput(`exit ${answer.code}\n${body || "(no output)"}`);
      setOutputIsError(answer.code !== 0);
    } else if (typeof answer.output === "string") {
      setOutput(answer.output);
      setOutputIsError(false);
    }
  };

  return (
    <div className="flex min-h-full flex-col gap-4 p-4">
      <div>
        <h1 className="text-[19px] font-semibold text-ink">{t("settings.page.cloudComputers" as never)}</h1>
        <p className="mt-1 max-w-2xl text-[13px] leading-5 text-ink-secondary">
          Cloud machines the bot can use: start one, run shell commands, move files in and out, and stop it. Keys are kept in this app's own secret file, readable only by you. A provider says "tested" only after a real call to it succeeded.
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {GROUPS.map((one) => (
          <button key={one} onClick={() => setGroup(one)}
            className={`h-7 rounded-full px-3 text-[12px] font-medium ${group === one ? "bg-ink text-white" : "bg-ink/[0.06] text-ink-secondary hover:bg-ink/[0.1]"}`}>
            {GROUP_LABEL[one]} <span className="opacity-60">{one === "all" ? rows.length : rows.filter((item) => item.group === one).length}</span>
          </button>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
        <div className="flex max-h-[520px] flex-col gap-1 overflow-y-auto rounded-xl border border-[var(--settings-edge)] p-1">
          {shown.map((one) => (
            <button key={one.id} onClick={() => { setSelected(one.id); setKey(""); setMessage(""); setOutput(""); setOutputIsError(false); setFileNote(""); setSsh(""); }}
              className={`flex flex-col gap-1 rounded-lg px-2.5 py-2 text-start ${selected === one.id ? "bg-ink/[0.07]" : "hover:bg-ink/[0.04]"}`}>
              <span className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
                {one.name}
                {one.connected && <Check size={13} className="text-emerald-600" aria-label="Connected" />}
              </span>
              <span className="flex flex-wrap gap-1">
                <Badge tone="quiet">{one.access}</Badge>
                <Badge tone={one.cardRequired ? "warn" : "good"}>{one.cardRequired ? "Card needed" : "No card"}</Badge>
                {one.tested && <Badge tone="good">Tested</Badge>}
              </span>
            </button>
          ))}
          {shown.length === 0 && <p className="p-3 text-[13px] text-ink-secondary">No provider in this group.</p>}
        </div>

        {row ? (
          <div className="flex flex-col gap-4 rounded-xl border border-[var(--settings-edge)] p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-[16px] font-semibold text-ink">{row.name}</h2>
                <p className="text-[12px] text-ink-secondary">{row.freeTier} · {row.offer}</p>
              </div>
              <div className="flex flex-wrap gap-1">
                <Badge tone={row.connected ? "good" : "quiet"}>{row.connected ? `Connected ${row.masked}` : "Not connected"}</Badge>
                <Badge tone={row.tested ? "good" : "warn"}>{row.tested ? "Tested" : "Not tested yet"}</Badge>
              </div>
            </div>

            <div className="flex flex-wrap gap-1">
              {row.features.map((one) => <Badge key={one} tone="quiet">{one}</Badge>)}
            </div>

            <div className="flex flex-wrap gap-3 text-[12px]">
              <a className="flex items-center gap-1 text-ink underline underline-offset-2" href={row.pricing} target="_blank" rel="noreferrer">Pricing <ExternalLink size={11} /></a>
              <a className="flex items-center gap-1 text-ink underline underline-offset-2" href={row.docs} target="_blank" rel="noreferrer">Docs <ExternalLink size={11} /></a>
            </div>

            <ol className="flex list-decimal flex-col gap-1.5 ps-5 text-[13px] leading-5 text-ink-secondary">
              {row.guide.map((step) => <li key={step}>{step}</li>)}
            </ol>

            <div className="flex flex-col gap-2">
              <label className="text-[12px] font-medium text-ink">{row.access === "CLI" ? "SSH target (user@host)" : "API key"}</label>
              <div className="flex gap-2">
                <input value={key} onChange={(event) => setKey(event.target.value)} type="password" autoComplete="off" spellCheck={false}
                  placeholder={row.connected ? `Saved: ${row.masked}` : row.access === "CLI" ? "root@203.0.113.10" : "Paste the key"}
                  className="h-8 flex-1 rounded-lg border border-[var(--settings-edge)] bg-transparent px-2 text-[13px] text-ink outline-none focus:border-ink/30" />
                <button onClick={async () => { const answer = await post("key", { key }); if (answer?.ok) setKey(""); }} disabled={busy !== ""}
                  className="h-8 rounded-lg bg-ink/[0.08] px-3 text-[12px] font-medium text-ink hover:bg-ink/[0.12] disabled:opacity-50">Save</button>
                <button onClick={() => void post("test")} disabled={busy !== ""}
                  className="flex h-8 items-center gap-1 rounded-lg bg-ink px-3 text-[12px] font-medium text-white disabled:opacity-50">
                  {busy === "test" ? <Loader2 size={12} className="animate-spin" /> : <Plug size={12} />} Test connection
                </button>
              </div>
              {row.lastTest && (
                <p className={`text-[12px] ${row.lastTest.ok ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}`}>
                  {row.lastTest.ok ? "Worked" : row.lastTest.tested ? "Failed" : "Not sent"}: {row.lastTest.detail}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-2 rounded-lg bg-ink/[0.03] p-3">
              <div className="flex items-center gap-2">
                <button onClick={() => void post("start", { ssh })} disabled={busy !== "" || !row.connected}
                  className="flex h-7 items-center gap-1 rounded-md bg-ink/[0.08] px-2.5 text-[12px] font-medium text-ink hover:bg-ink/[0.12] disabled:opacity-40">
                  {busy === "start" ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />} Start
                </button>
                <button onClick={() => void post("stop")} disabled={busy !== "" || !row.machine}
                  className="flex h-7 items-center gap-1 rounded-md bg-ink/[0.08] px-2.5 text-[12px] font-medium text-ink hover:bg-ink/[0.12] disabled:opacity-40">
                  <Square size={12} /> Stop
                </button>
                <span className="text-[12px] text-ink-secondary">{row.machine ? `Running ${row.machine.id}` : "No machine running"}</span>
              </div>
              {row.group === "cli-ssh" && (
                <input value={ssh} onChange={(event) => setSsh(event.target.value)} placeholder="user@host for this VM (optional override)"
                  className="h-8 rounded-lg border border-[var(--settings-edge)] bg-transparent px-2 text-[13px] text-ink outline-none focus:border-ink/30" />
              )}
              {row.machine?.shell === "none" && (
                <div className="rounded-md bg-amber-500/10 px-2.5 py-1.5 text-[11px] leading-4 text-amber-800 dark:text-amber-300">
                  Browser-only session (no shell on this provider).{row.machine.browserUrl ? " CDP / WebSocket URL is active for browser tools." : ""}
                </div>
              )}
              <div className="flex gap-2">
                <input value={command} onChange={(event) => setCommand(event.target.value)} spellCheck={false}
                  placeholder="Shell command to run, e.g. uname -a"
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" || busy !== "" || !row.machine) return;
                    event.preventDefault();
                    void runCommand();
                  }}
                  className="h-8 flex-1 rounded-lg border border-[var(--settings-edge)] bg-transparent px-2 font-mono text-[12px] text-ink outline-none focus:border-ink/30" />
                <button onClick={() => void runCommand()}
                  disabled={busy !== "" || !row.machine}
                  className="flex h-8 items-center gap-1 rounded-lg bg-ink px-3 text-[12px] font-medium text-white disabled:opacity-40">
                  {busy === "exec" ? <Loader2 size={12} className="animate-spin" /> : <Terminal size={12} />} Run
                </button>
              </div>
              {output && <pre className={`max-h-40 overflow-auto whitespace-pre-wrap rounded-md p-2 text-[11px] leading-4 ${outputIsError ? "bg-red-950/90 text-red-100" : "bg-black/80 text-white/90"}`}>{output}</pre>}
              <div className="flex flex-wrap items-center gap-2">
                <input value={filePath} onChange={(event) => setFilePath(event.target.value)} spellCheck={false}
                  className="h-8 min-w-0 flex-1 rounded-lg border border-[var(--settings-edge)] bg-transparent px-2 font-mono text-[12px] text-ink outline-none focus:border-ink/30" />
                <label className={`flex h-8 items-center gap-1 rounded-lg bg-ink/[0.08] px-3 text-[12px] font-medium text-ink ${row.machine ? "cursor-pointer hover:bg-ink/[0.12]" : "pointer-events-none opacity-40"}`}>
                  Upload
                  <input type="file" className="hidden" onChange={async (event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (!file || !row.machine) return;
                    setFileNote("Uploading…");
                    const bytes = new Uint8Array(await file.arrayBuffer());
                    let binary = "";
                    for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
                    const answer = await post("put", { path: filePath, contentBase64: btoa(binary) });
                    setFileNote(answer ? `Uploaded ${file.name} to ${filePath}.` : "Upload failed. See the message above.");
                  }} />
                </label>
                <button onClick={async () => {
                  setFileNote("Downloading…");
                  const answer = await post("get", { path: filePath });
                  if (!answer || typeof answer.contentBase64 !== "string") { setFileNote("Download failed. See the message above."); return; }
                  const encoded = answer.contentBase64;
                  const bytes = encoded ? Uint8Array.from(atob(encoded), (one) => one.charCodeAt(0)) : new Uint8Array(0);
                  const blob = new Blob([bytes]);
                  const url = URL.createObjectURL(blob);
                  const link = document.createElement("a");
                  link.href = url;
                  link.download = filePath.split("/").pop() || "file";
                  link.click();
                  URL.revokeObjectURL(url);
                  setFileNote(`Downloaded ${filePath} (${bytes.length} bytes).`);
                }} disabled={busy !== "" || !row.machine}
                  className="h-8 rounded-lg bg-ink/[0.08] px-3 text-[12px] font-medium text-ink hover:bg-ink/[0.12] disabled:opacity-40">Download</button>
              </div>
              {fileNote && <p className="text-[11px] text-ink-secondary">{fileNote}</p>}
            </div>

            {message && <p className="text-[12px] text-ink-secondary">{message}</p>}
          </div>
        ) : (
          <div className="rounded-xl border border-[var(--settings-edge)] p-4 text-[13px] text-ink-secondary">Pick a provider.</div>
        )}
      </div>
    </div>
  );
}
