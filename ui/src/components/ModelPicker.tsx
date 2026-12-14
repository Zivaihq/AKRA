import React, { useState } from 'react';
import { Bot } from '../types/composer';
import { Sparkles, ChevronUp, ChevronDown, Check, Zap, Cpu } from 'lucide-react';
import { cn } from '../utils/cn';

interface ModelPickerProps {
  bot: Bot;
  threadId?: string;
  openUp?: boolean;
  onModelSelect?: (model: string) => void;
}

const AVAILABLE_MODELS = [
  {
    id: 'claude-3-7-sonnet',
    name: 'Claude 3.7 Sonnet',
    desc: 'Hybrid reasoning & coding',
    badge: 'Recommended',
    tagColor: 'text-amber-400 bg-amber-400/10 border-amber-400/20',
  },
  {
    id: 'gemini-2-0-flash',
    name: 'Gemini 2.0 Flash',
    desc: 'Ultra-fast multimodal streaming',
    badge: 'Fastest',
    tagColor: 'text-blue-400 bg-blue-400/10 border-blue-400/20',
  },
  {
    id: 'gpt-4-5-preview',
    name: 'GPT-4.5 Preview',
    desc: 'Deep world knowledge & steerability',
    badge: 'Frontier',
    tagColor: 'text-emerald-400 bg-emerald-400/10 border-emerald-400/20',
  },
  {
    id: 'claude-3-5-sonnet',
    name: 'Claude 3.5 Sonnet',
    desc: 'Industry standard coding champion',
    badge: 'Stable',
    tagColor: 'text-purple-400 bg-purple-400/10 border-purple-400/20',
  },
  {
    id: 'deepseek-r1',
    name: 'DeepSeek R1',
    desc: 'Open reasoning math & logic',
    badge: 'Reasoning',
    tagColor: 'text-cyan-400 bg-cyan-400/10 border-cyan-400/20',
  },
];

export function ModelPicker({
  bot,
  openUp = true,
  onModelSelect,
}: ModelPickerProps) {
  const [isOpen, setIsOpen] = useState(false);

  const currentModel =
    AVAILABLE_MODELS.find((m) => m.name === bot.model || m.id === bot.model) ||
    AVAILABLE_MODELS[0];

  const handleSelect = (modelName: string) => {
    bot.model = modelName;
    onModelSelect?.(modelName);
    setIsOpen(false);
  };

  return (
    <div className="relative w-full">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen(!isOpen);
        }}
        title={`Model: ${currentModel.name}`}
        className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[13px] text-white/70 transition-colors hover:bg-white/10 hover:text-white"
      >
        <Sparkles size={14} className="text-amber-400 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate font-medium text-white">
          {currentModel.name}
        </span>
        <span className="shrink-0 text-[10px] text-white/40 font-mono">
          {currentModel.badge}
        </span>
        {openUp ? (
          <ChevronUp size={13} className="text-white/40 shrink-0" />
        ) : (
          <ChevronDown size={13} className="text-white/40 shrink-0" />
        )}
      </button>

      {isOpen && (
        <div
          className={cn(
            'absolute left-0 z-50 w-[324px] rounded-xl border border-white/15 bg-[#141414] p-1.5 shadow-2xl backdrop-blur-xl',
            openUp ? 'bottom-full mb-1' : 'top-full mt-1'
          )}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-2 py-1 text-[11px] font-semibold tracking-wider uppercase text-white/40 border-b border-white/10 mb-1">
            Select Language Model
          </div>
          <div className="flex flex-col gap-0.5">
            {AVAILABLE_MODELS.map((model) => {
              const isSelected =
                model.name === currentModel.name || model.id === currentModel.id;
              return (
                <button
                  key={model.id}
                  type="button"
                  onClick={() => handleSelect(model.name)}
                  className={cn(
                    'flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[12px] transition-colors',
                    isSelected
                      ? 'bg-white/15 text-white'
                      : 'text-white/70 hover:bg-white/10 hover:text-white'
                  )}
                >
                  <div className="min-w-0 flex-1 pr-2">
                    <div className="flex items-center gap-1.5 font-medium text-white text-[12.5px]">
                      {model.name}
                      <span
                        className={cn(
                          'px-1.5 py-0.2 rounded text-[9.5px] border font-sans',
                          model.tagColor
                        )}
                      >
                        {model.badge}
                      </span>
                    </div>
                    <div className="text-[11px] text-white/45 truncate">
                      {model.desc}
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
