import React, { useState } from 'react';
import { ShieldCheck, ShieldAlert, Zap, ChevronUp, Check, Settings2 } from 'lucide-react';
import { cn } from '../utils/cn';

interface ApprovalModeSelectorProps {
  approvalMode: 'manual' | 'read-only' | 'auto' | string;
  autoApprove?: boolean;
  providerName?: string;
  driverKind?: string;
  onSelect?: (mode: string) => void;
  disabled?: boolean;
  trustedModesAvailable?: boolean;
  onManageCommandAllowlist?: () => void;
}

const MODES = [
  {
    id: 'manual',
    name: 'Ask before commands',
    icon: ShieldCheck,
    desc: 'Prompts for approval before terminal execution',
    badge: 'Safest',
    color: 'text-emerald-400',
  },
  {
    id: 'read-only',
    name: 'Auto-approve read-only',
    icon: ShieldAlert,
    desc: 'Runs grep, cat, ls automatically; prompts for writes',
    badge: 'Balanced',
    color: 'text-amber-400',
  },
  {
    id: 'auto',
    name: 'Full autonomy (YOLO)',
    icon: Zap,
    desc: 'Executes tools and terminal commands immediately',
    badge: 'Fastest',
    color: 'text-purple-400',
  },
];

export function ApprovalModeSelector({
  approvalMode,
  autoApprove,
  providerName = 'Local Sandbox',
  driverKind = 'isolated-env',
  onSelect,
  disabled = false,
  trustedModesAvailable = true,
  onManageCommandAllowlist,
}: ApprovalModeSelectorProps) {
  const [open, setOpen] = useState(false);

  const activeMode =
    MODES.find((m) => m.id === approvalMode) || MODES[0];

  const Icon = activeMode.icon;

  return (
    <div className="relative w-full">
      <button
        type="button"
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(!open);
        }}
        title={`Approvals: ${activeMode.name} (${providerName})`}
        className={cn(
          'flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[13px] text-white/70 transition-colors hover:bg-white/10 hover:text-white',
          disabled && 'opacity-50 cursor-not-allowed'
        )}
      >
        <Icon size={15} className={cn(activeMode.color, 'shrink-0')} aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate font-medium text-white">
          {activeMode.name}
        </span>
        <span className="shrink-0 text-[10px] text-white/40 font-mono">
          {providerName}
        </span>
        <ChevronUp size={13} className="text-white/40 shrink-0" />
      </button>

      {open && (
        <div
          className="absolute bottom-full left-0 z-50 mb-1 w-[324px] rounded-xl border border-white/15 bg-[#141414] p-1.5 shadow-2xl backdrop-blur-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-2 py-1 text-[11px] font-semibold tracking-wider uppercase text-white/40 flex items-center justify-between border-b border-white/10 mb-1">
            <span>Execution Approvals</span>
            <span className="text-[9.5px] font-mono text-white/30 lowercase">
              {driverKind}
            </span>
          </div>

          <div className="flex flex-col gap-0.5">
            {MODES.map((mode) => {
              const isSelected = mode.id === approvalMode;
              const ModeIcon = mode.icon;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => {
                    onSelect?.(mode.id);
                    setOpen(false);
                  }}
                  className={cn(
                    'flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[12px] transition-colors',
                    isSelected
                      ? 'bg-white/15 text-white'
                      : 'text-white/70 hover:bg-white/10 hover:text-white'
                  )}
                >
                  <div className="flex items-start gap-2 min-w-0 flex-1 pr-2">
                    <ModeIcon size={14} className={cn(mode.color, 'mt-0.5 shrink-0')} />
                    <div className="min-w-0">
                      <div className="font-medium text-white text-[12px] flex items-center gap-1.5">
                        {mode.name}
                        <span className="text-[9px] px-1 py-0.2 rounded bg-white/10 text-white/60">
                          {mode.badge}
                        </span>
                      </div>
                      <div className="text-[10.5px] text-white/45 truncate">
                        {mode.desc}
                      </div>
                    </div>
                  </div>
                  {isSelected && (
                    <Check size={14} className="text-emerald-400 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>

          {onManageCommandAllowlist && (
            <div className="mt-1 pt-1 border-t border-white/10">
              <button
                type="button"
                onClick={() => {
                  onManageCommandAllowlist();
                  setOpen(false);
                }}
                className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] text-white/60 hover:text-white hover:bg-white/10 transition-colors"
              >
                <Settings2 size={12} />
                <span>Manage command allowlist</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
