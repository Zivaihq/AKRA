import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Settings2, RefreshCw, Crosshair, EyeOff } from 'lucide-react';

export type NotchEdge = 'top' | 'bottom' | 'left' | 'right';
export type NotchSize = 'small' | 'medium' | 'large';
export type NotchVisibility = 'always' | 'hover' | 'hidden';
export type NotchResetFormat = 'remaining' | 'date';

export interface NotchProvider {
  id: string;
  name: string;
  state?: string;
  plan?: string;
  note?: string;
  windows?: Array<{ used: number }>;
}

export interface NotchSettings {
  enabled: string[];
  edge: NotchEdge;
  size: NotchSize;
  visibility: NotchVisibility;
  resetFormat: NotchResetFormat;
  accent: string;
}

export interface NotchState {
  settings: NotchSettings;
  providers: NotchProvider[];
  updatedAt: number;
}

interface NotchSettingsPanelProps {
  open: boolean;
  state: NotchState | null;
  onToggle: () => void;
  onSet: (patch: Partial<NotchSettings>) => void;
  onRefresh: () => void;
  onRecenter: () => void;
  onHide: () => void;
}

const EDGES: Array<{ value: NotchEdge; label: string }> = [
  { value: 'right', label: 'Right' },
  { value: 'left', label: 'Left' },
  { value: 'top', label: 'Top' },
  { value: 'bottom', label: 'Bottom' },
];

const SIZES: Array<{ value: NotchSize; label: string }> = [
  { value: 'small', label: 'S' },
  { value: 'medium', label: 'M' },
  { value: 'large', label: 'L' },
];

const REST_STATES: Array<{ value: NotchVisibility; label: string }> = [
  { value: 'hover', label: 'On hover' },
  { value: 'always', label: 'Always' },
  { value: 'hidden', label: 'Hidden' },
];

const RESET_FORMATS: Array<{ value: NotchResetFormat; label: string }> = [
  { value: 'remaining', label: 'Time left' },
  { value: 'date', label: 'Reset date' },
];

const ROW = 'flex items-center justify-between gap-2 py-1';
const LABEL = 'text-[12px] text-white/75';
const SEG = 'flex items-center gap-0.5 rounded-full bg-white/10 p-0.5';
const SEG_BUTTON = 'h-6 rounded-full px-2.5 text-[11px] font-medium transition-colors cursor-pointer';

function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: Array<{ value: T; label: string }>;
  value: T | undefined;
  onChange: (next: T) => void;
  label: string;
}) {
  return (
    <div className={SEG} role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          aria-pressed={value === option.value}
          className={`${SEG_BUTTON} ${
            value === option.value ? 'bg-white text-zinc-900' : 'text-white/60 hover:text-white'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function providerSummary(provider: NotchProvider): string {
  if (provider.state === 'ok' && Array.isArray(provider.windows) && provider.windows.length) {
    return `${Math.round(Math.max(...provider.windows.map((w) => w.used)))}% used`;
  }
  return provider.note || (provider.state === 'needs-auth' ? 'Sign in needed' : provider.state || 'No reading');
}

export function NotchSettingsPanel({
  open,
  state,
  onToggle,
  onSet,
  onRefresh,
  onRecenter,
  onHide,
}: NotchSettingsPanelProps) {
  const settings = state?.settings;
  const providers = state?.providers || [];
  const readAt = state?.updatedAt ? new Date(state.updatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : 'not yet';

  const toggleProvider = (id: string, enabled: boolean) => {
    const current = new Set(settings?.enabled || []);
    if (enabled) current.add(id);
    else current.delete(id);
    onSet({ enabled: Array.from(current).filter((value) => value === 'claude' || value === 'codex') });
  };

  return (
    <div className="mx-4 mb-2 w-[calc(100%-2rem)]">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className={`flex w-full items-center justify-between gap-2 rounded-2xl border border-white/12 px-3 py-2 text-left transition-colors cursor-pointer ${
          open ? 'bg-white/10' : 'bg-black/25 hover:bg-black/35'
        }`}
      >
        <span className="flex items-center gap-1.5 text-[12px] font-medium text-white/85">
          <Settings2 size={13} className="text-sky-300" />
          Notch
        </span>
        <span className="text-[10px] text-white/40">
          {settings ? `${settings.edge} edge · ${settings.visibility}` : 'Loading…'}
        </span>
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="overflow-hidden"
          >
            <div className="mt-2 rounded-2xl border border-white/12 bg-black/30 px-3 py-2.5 text-white/80">
              {!settings ? (
                <p className="py-1 text-[12px] text-white/50">Reading notch settings…</p>
              ) : (
                <>
                  <div className={ROW}>
                    <span className={LABEL}>Screen edge</span>
                    <Segmented options={EDGES} value={settings.edge} label="Screen edge" onChange={(edge) => onSet({ edge })} />
                  </div>
                  <div className={ROW}>
                    <span className={LABEL}>Size</span>
                    <Segmented options={SIZES} value={settings.size} label="Size" onChange={(size) => onSet({ size })} />
                  </div>
                  <div className={ROW}>
                    <span className={LABEL}>At rest</span>
                    <Segmented options={REST_STATES} value={settings.visibility} label="At rest" onChange={(visibility) => onSet({ visibility })} />
                  </div>
                  <div className={ROW}>
                    <span className={LABEL}>Reset shows</span>
                    <Segmented options={RESET_FORMATS} value={settings.resetFormat} label="Reset format" onChange={(resetFormat) => onSet({ resetFormat })} />
                  </div>

                  <div className="mt-1.5 border-t border-white/10 pt-1.5">
                    <div className="mb-1 flex items-center justify-between">
                      <span className="text-[10px] uppercase tracking-[0.08em] text-white/40">Providers</span>
                      <span className="text-[10px] text-white/40">Read {readAt}</span>
                    </div>
                    {providers.length === 0 ? (
                      <p className="py-1 text-[11px] text-white/50">
                        No provider to read yet. Sign in to Claude Code or Codex on this Mac.
                      </p>
                    ) : (
                      providers.map((provider) => (
                        <label key={provider.id} className="flex cursor-pointer items-center gap-2 py-1">
                          <input
                            type="checkbox"
                            checked={(settings.enabled || []).includes(provider.id)}
                            onChange={(event) => toggleProvider(provider.id, event.target.checked)}
                            className="size-3.5 accent-amber-400"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[12px] text-white/85">{provider.name}</span>
                            <span className="block truncate text-[10px] text-white/40">
                              {providerSummary(provider)}
                              {provider.plan ? ` · ${provider.plan}` : ''}
                            </span>
                          </span>
                        </label>
                      ))
                    )}
                  </div>

                  <div className="mt-1.5 flex items-center gap-1.5 border-t border-white/10 pt-2">
                    <button
                      type="button"
                      onClick={onRefresh}
                      className="flex h-7 items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 text-[11px] text-white/80 transition-colors hover:bg-white/15 hover:text-white cursor-pointer"
                    >
                      <RefreshCw size={11} /> Refresh
                    </button>
                    <button
                      type="button"
                      onClick={onRecenter}
                      className="flex h-7 items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 text-[11px] text-white/80 transition-colors hover:bg-white/15 hover:text-white cursor-pointer"
                    >
                      <Crosshair size={11} /> Recentre
                    </button>
                    <button
                      type="button"
                      onClick={onHide}
                      className="flex h-7 items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 text-[11px] text-white/80 transition-colors hover:bg-white/15 hover:text-white cursor-pointer"
                    >
                      <EyeOff size={11} /> Hide 1h
                    </button>
                  </div>
                </>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
