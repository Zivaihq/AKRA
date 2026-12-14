import React, { useState } from 'react';
import { Bot, ComposerTask } from '../types/composer';
import { Terminal, Globe, Monitor, FileCode, ChevronUp, Check, MapPin } from 'lucide-react';
import { cn } from '../utils/cn';

interface PlaceChipProps {
  bot: Bot;
  task?: ComposerTask;
  live?: boolean;
  disabled?: boolean;
  onPin?: (surface: string) => void;
}

const SURFACES = [
  { id: 'terminal', name: 'Terminal Shell', icon: Terminal, desc: 'CLI environment & build tools' },
  { id: 'browser', name: 'Web Browser', icon: Globe, desc: 'DOM preview & web search' },
  { id: 'desktop', name: 'Host Desktop', icon: Monitor, desc: 'Full workspace & filesystem' },
  { id: 'scratchpad', name: 'Scratchpad', icon: FileCode, desc: 'Buffer drafting & code notes' },
];

export function PlaceChip({
  bot,
  task,
  live = false,
  disabled = false,
  onPin,
}: PlaceChipProps) {
  const [open, setOpen] = useState(false);
  const currentSurface =
    SURFACES.find((s) => s.id === (task?.surface || bot.surface)) || SURFACES[0];
  const Icon = currentSurface.icon;

  return (
    <div className="relative w-full">
      <button
        type="button"
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(!open);
        }}
        title={`Surface workspace: ${currentSurface.name}`}
        className={cn(
          'flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[13px] text-white/70 transition-colors hover:bg-white/10 hover:text-white',
          disabled && 'opacity-50 cursor-not-allowed'
        )}
      >
        <MapPin size={15} className="text-sky-400 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate font-medium text-white">
          {currentSurface.name}
        </span>
        {live && (
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping mr-1" />
        )}
        <ChevronUp size={13} className="text-white/40 shrink-0" />
      </button>

      {open && (
        <div
          className="absolute bottom-full left-0 z-50 mb-1 w-[324px] rounded-xl border border-white/15 bg-[#141414] p-1.5 shadow-2xl backdrop-blur-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-2 py-1 text-[11px] font-semibold tracking-wider uppercase text-white/40 border-b border-white/10 mb-1">
            Pin Workspace Surface
          </div>
          <div className="flex flex-col gap-0.5">
            {SURFACES.map((surf) => {
              const isSelected = surf.id === (task?.surface || bot.surface);
              const SurfIcon = surf.icon;
              return (
                <button
                  key={surf.id}
                  type="button"
                  onClick={() => {
                    onPin?.(surf.id);
                    setOpen(false);
                  }}
                  className={cn(
                    'flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[12px] transition-colors',
                    isSelected
                      ? 'bg-white/15 text-white'
                      : 'text-white/70 hover:bg-white/10 hover:text-white'
                  )}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <SurfIcon size={14} className="text-sky-400 shrink-0" />
                    <div>
                      <div className="font-medium text-white text-[12px]">
                        {surf.name}
                      </div>
                      <div className="text-[10.5px] text-white/45 truncate">
                        {surf.desc}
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
        </div>
      )}
    </div>
  );
}
