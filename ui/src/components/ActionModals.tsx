import React, { useEffect, useState } from 'react';
import { X, KeyRound, Bot, Activity, Puzzle, Zap, Sparkles, Terminal, Check, Layers, Cpu, ShieldCheck } from 'lucide-react';
import { Bot as BotType } from '../types/composer';

interface ActionModalsProps {
  activeBot: BotType;
  onUpdateBot?: (patch: Partial<BotType>) => void;
  onAddNewBot?: (bot: BotType) => void;
}

export function ActionModals({
  activeBot,
  onUpdateBot,
  onAddNewBot,
}: ActionModalsProps) {
  const [modalType, setModalType] = useState<string | null>(null);
  const [modalData, setModalData] = useState<any>(null);

  useEffect(() => {
    const handleAction = (e: CustomEvent) => {
      const detail = e.detail;
      if (detail?.name === 'tab' && detail.tab === 'overview') {
        setModalType('overview');
      } else if (detail?.name === 'settings') {
        setModalType('botSettings');
      } else if (detail?.name === 'openApi') {
        setModalType('apiKey');
      } else if (detail?.name === 'routines') {
        setModalType('routines');
      } else if (detail?.name === 'call') {
        setModalType('call');
        setModalData(detail);
      } else if (detail?.name === 'commandAllowlist') {
        setModalType('commandAllowlist');
        setModalData(detail);
      }
    };

    window.addEventListener('evie:action' as any, handleAction);
    return () => window.removeEventListener('evie:action' as any, handleAction);
  }, []);

  if (!modalType) return null;

  const close = () => {
    setModalType(null);
    setModalData(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4 animate-in fade-in duration-150"
      onClick={close}
    >
      <div
        className="w-[480px] max-w-[94vw] max-h-[85vh] overflow-y-auto rounded-3xl border border-white/15 bg-[#17181c] p-6 text-white shadow-2xl relative"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={close}
          className="absolute top-5 right-5 p-1.5 rounded-full text-white/50 hover:text-white hover:bg-white/10 transition-colors"
        >
          <X size={16} />
        </button>

        {modalType === 'overview' && (
          <div>
            <div className="flex items-center gap-2.5 mb-4">
              <div className="p-2 rounded-2xl bg-amber-400/10 text-amber-400">
                <Layers size={20} />
              </div>
              <div>
                <h3 className="font-semibold text-lg text-white">Composer Overview</h3>
                <p className="text-xs text-white/50">Thread metadata & active runtime</p>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-between">
                <div>
                  <span className="text-white/40 block text-[11px]">Active Agent</span>
                  <span className="font-medium text-sm text-white">{activeBot.name}</span>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-mono text-[11px]">
                  Online &bull; Idle
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/10">
                  <span className="text-white/40 block text-[11px]">Model Engine</span>
                  <span className="font-medium text-white">{activeBot.model}</span>
                </div>
                <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/10">
                  <span className="text-white/40 block text-[11px]">Surface</span>
                  <span className="font-medium text-white capitalize">{activeBot.surface}</span>
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/10">
                <span className="text-white/40 block text-[11px] mb-1">Session Statistics</span>
                <div className="flex items-center justify-between text-white/80 py-1">
                  <span>Context Tokens scrubbed:</span>
                  <span className="font-mono text-white">14,820</span>
                </div>
                <div className="flex items-center justify-between text-white/80 py-1">
                  <span>Total turns completed:</span>
                  <span className="font-mono text-white">4 turns</span>
                </div>
                <div className="flex items-center justify-between text-white/80 py-1">
                  <span>Isolated environment sandbox:</span>
                  <span className="text-emerald-400 font-medium">docker-local-01</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {modalType === 'apiKey' && (
          <div>
            <div className="flex items-center gap-2.5 mb-4">
              <div className="p-2 rounded-2xl bg-blue-400/10 text-blue-400">
                <KeyRound size={20} />
              </div>
              <div>
                <h3 className="font-semibold text-lg text-white">API Key Credentials</h3>
                <p className="text-xs text-white/50">Provider authentication keys</p>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/10">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-medium text-white">Gemini API Key</span>
                  <span className="text-[10px] text-emerald-400 bg-emerald-400/10 px-2 py-0.5 rounded-full border border-emerald-400/20">
                    Connected (Environment Proxy)
                  </span>
                </div>
                <p className="text-[11px] text-white/50">
                  Server-side runtime proxy is configured. Keys are secured server-side.
                </p>
              </div>

              <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/10">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-medium text-white">Anthropic / Claude API Key</span>
                  <span className="text-[10px] text-amber-400 bg-amber-400/10 px-2 py-0.5 rounded-full border border-amber-400/20">
                    Active
                  </span>
                </div>
                <input
                  type="password"
                  defaultValue="sk-ant-api03-••••••••••••••••••••"
                  readOnly
                  className="w-full mt-1 px-3 py-1.5 rounded-xl bg-black/40 border border-white/10 text-white/60 font-mono text-[11px] outline-none"
                />
              </div>
            </div>
          </div>
        )}

        {modalType === 'botSettings' && (
          <div>
            <div className="flex items-center gap-2.5 mb-4">
              <div className="p-2 rounded-2xl bg-purple-400/10 text-purple-400">
                <Bot size={20} />
              </div>
              <div>
                <h3 className="font-semibold text-lg text-white">Bot Profile: {activeBot.name}</h3>
                <p className="text-xs text-white/50">Mascot expression and persona settings</p>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/10">
                <span className="text-white/60 block text-[11px] mb-2 font-medium">
                  Mascot Expression
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {(['happy', 'thinking', 'busy', 'listening', 'curious', 'alert'] as const).map(
                    (expr) => (
                      <button
                        key={expr}
                        type="button"
                        onClick={() => onUpdateBot?.({ mascotExpression: expr })}
                        className={`px-3 py-1.5 rounded-xl text-xs font-medium capitalize transition-all ${
                          activeBot.mascotExpression === expr
                            ? 'bg-purple-500 text-white shadow-lg'
                            : 'bg-white/5 hover:bg-white/10 text-white/70'
                        }`}
                      >
                        {expr}
                      </button>
                    )
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {modalType === 'routines' && (
          <div>
            <div className="flex items-center gap-2.5 mb-4">
              <div className="p-2 rounded-2xl bg-emerald-400/10 text-emerald-400">
                <Zap size={20} />
              </div>
              <div>
                <h3 className="font-semibold text-lg text-white">Automated Routines</h3>
                <p className="text-xs text-white/50">Scheduled scripts & recurring agent triggers</p>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              {[
                { name: 'Git Commit & Push Watcher', desc: 'Triggers on code modified', active: true },
                { name: 'Build Health Diagnostic', desc: 'Runs every 15m in sandbox', active: true },
                { name: 'Discord Webhook Forwarder', desc: 'Alerts team on failed tests', active: false },
              ].map((r, i) => (
                <div
                  key={i}
                  className="p-3 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-between"
                >
                  <div>
                    <span className="font-medium text-white block">{r.name}</span>
                    <span className="text-[11px] text-white/40">{r.desc}</span>
                  </div>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-mono ${
                      r.active
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-white/10 text-white/40'
                    }`}
                  >
                    {r.active ? 'Enabled' : 'Paused'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {modalType === 'commandAllowlist' && (
          <div>
            <div className="flex items-center gap-2.5 mb-4">
              <div className="p-2 rounded-2xl bg-cyan-400/10 text-cyan-400">
                <ShieldCheck size={20} />
              </div>
              <div>
                <h3 className="font-semibold text-lg text-white">Command Allowlist</h3>
                <p className="text-xs text-white/50">
                  Pre-authorized safe commands for {modalData?.botName || activeBot.name}
                </p>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              {[
                'npm run test',
                'git status',
                'git diff',
                'ls -la',
                'cat package.json',
                'tsc --noEmit',
              ].map((cmd, idx) => (
                <div
                  key={idx}
                  className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10 font-mono text-[11px] flex items-center justify-between text-white/80"
                >
                  <span>$ {cmd}</span>
                  <Check size={13} className="text-emerald-400" />
                </div>
              ))}
            </div>
          </div>
        )}

        {modalType === 'call' && (
          <div className="text-center py-4">
            <div className="w-16 h-16 rounded-full bg-emerald-500/20 border-2 border-emerald-500/40 mx-auto mb-3 flex items-center justify-center animate-pulse">
              <Bot size={28} className="text-emerald-400" />
            </div>
            <h3 className="font-semibold text-lg text-white">Voice Call with {activeBot.name}</h3>
            <p className="text-xs text-white/50 mt-1 mb-4">
              Realtime audio stream connected. Speak directly into microphone.
            </p>
            <div className="flex items-center justify-center gap-1.5 h-6 mb-6">
              {[4, 12, 20, 8, 16, 24, 14, 6].map((h, i) => (
                <span
                  key={i}
                  style={{ height: `${h}px` }}
                  className="w-1 bg-emerald-400 rounded-full animate-pulse"
                />
              ))}
            </div>
            <button
              type="button"
              onClick={close}
              className="px-5 py-2 rounded-full bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/30 text-rose-300 font-medium text-xs transition-colors"
            >
              End Voice Call
            </button>
          </div>
        )}

        <div className="mt-5 pt-3 border-t border-white/10 flex justify-end">
          <button
            type="button"
            onClick={close}
            className="px-4 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-medium text-white transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
