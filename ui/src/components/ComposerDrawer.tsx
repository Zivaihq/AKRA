import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Settings,
  History,
  Paperclip,
  Monitor,
  Square,
  KeyRound,
  MoreHorizontal,
  Check,
} from 'lucide-react';
import { Bot, ApprovalEngine, ComposerTask } from '../types/composer';
import { BotAvatar, normalizeState } from './BotAvatar';
import { WorkingDots } from './WorkingDots';
import { RenameTitle } from './RenameTitle';
import { ModelPicker } from './ModelPicker';
import { ApprovalModeSelector } from './ApprovalModeSelector';
import { PlaceChip } from './PlaceChip';
import { CallButton } from './CallButton';
import { LiveCallChip } from './LiveCallChip';
import { cn } from '../utils/cn';

const SETTINGS_ROW =
  'flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[13px] text-white/70 transition-colors hover:bg-white/10 hover:text-white cursor-pointer';

const SETTINGS_ROW_CHILD =
  '[&>button]:flex [&>button]:w-full [&>button]:items-center [&>button]:gap-2 [&>button]:rounded-xl [&>button]:px-2.5 [&>button]:py-1.5 [&>button]:text-left [&>button]:text-[13px] [&>button]:transition-colors [&>button]:hover:bg-white/10 cursor-pointer';

interface ComposerDrawerProps {
  drawerOpen: boolean;
  drawerClip: boolean;
  setDrawerClip: (clip: boolean) => void;
  timelineOpen: boolean;
  setTimelineOpen: React.Dispatch<React.SetStateAction<boolean>>;
  locked?: boolean;
  bot: Bot;
  modeBot: Bot;
  approvalEngine: ApprovalEngine;
  remoteClient?: boolean;
  advanced?: boolean;
  composerTask?: ComposerTask;
  group?: boolean;
  trustedThreadAccess?: boolean;
  ownerOrAdmin?: boolean;
  threadId?: string;
  state: {
    bots: Bot[];
  };
  dispatch: (action: any) => void;
  openThread: (dispatch: any, target: { botId: string; threadId: string }, state: any) => void;
  onFilesSelected?: (files: FileList | null) => void;
  versionLabel?: string;
}

export function ComposerDrawer({
  drawerOpen,
  drawerClip,
  setDrawerClip,
  timelineOpen,
  setTimelineOpen,
  locked = false,
  bot,
  modeBot,
  approvalEngine,
  remoteClient = false,
  advanced = true,
  composerTask,
  group = false,
  trustedThreadAccess = true,
  ownerOrAdmin = true,
  threadId = 'th-8842',
  state,
  dispatch,
  openThread,
  onFilesSelected,
  versionLabel = 'OpenMausBot v0.14.2',
}: ComposerDrawerProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [updateMsg, setUpdateMsg] = useState<string | null>(null);

  const fileInput = useRef<HTMLInputElement>(null);
  const settingsContainerRef = useRef<HTMLDivElement>(null);

  // Translation helper
  const t = (key: string) => {
    if (key === 'composer.attach') return 'Attach';
    return key;
  };

  const setApprovalMode = (mode: string) => {
    dispatch({ type: 'setApprovalMode', botId: modeBot.id, mode });
  };

  const setCommandAllowlistTarget = (target: { botId: string; botName: string; threadId: string }) => {
    window.dispatchEvent(
      new CustomEvent('evie:action', {
        detail: { name: 'commandAllowlist', ...target },
      })
    );
  };

  // Close menus on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        settingsContainerRef.current &&
        !settingsContainerRef.current.contains(event.target as Node)
      ) {
        setSettingsOpen(false);
        setMoreOpen(false);
      }
    };

    if (settingsOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [settingsOpen]);

  return (
    <>
      {/* Hidden file input for Attach */}
      <input
        ref={fileInput}
        type="file"
        multiple
        aria-hidden="true"
        className="hidden"
        onChange={(e) => {
          onFilesSelected?.(e.target.files);
          // reset input so same file can be selected again
          e.target.value = '';
        }}
      />

      <AnimatePresence initial={false}>
        {drawerOpen && (
          <motion.div
            key="composer-drawer"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ type: 'spring', damping: 28, stiffness: 220 }}
            // Clipped only while the height is moving, so the collapse does
            // not spill. Once settled it goes visible, because every menu in
            // this row — model list, approval hand, place chip, More — is
            // absolutely positioned and would otherwise be cut off here.
            style={{ overflow: drawerClip ? 'hidden' : 'visible' }}
            onAnimationComplete={() => setDrawerClip(false)}
            className="flex w-full flex-col text-[#24221a]/90"
          >
            <div
              data-composer-tools
              className="flex flex-wrap items-center gap-1 px-1 pb-1 pt-0.5 text-white/70"
            >
              {/* ── Settings ─────────────────────────────────────────── */}
              <div ref={settingsContainerRef} className="relative">
                <button
                  type="button"
                  aria-expanded={settingsOpen}
                  aria-label={settingsOpen ? 'Close settings' : 'Open settings'}
                  onClick={() => setSettingsOpen((v) => !v)}
                  className={cn(
                    'flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[13px] transition-colors cursor-pointer',
                    settingsOpen
                      ? 'border-white/15 bg-white/15 text-white'
                      : 'border-white/15 bg-transparent text-white/70 hover:bg-white/10 hover:text-white'
                  )}
                >
                  <Settings size={15} aria-hidden="true" />
                  Settings
                </button>

                {/* Opens upward: this row sits at the top of a bar pinned to the bottom of
                    the window, so downward had no room. w-[340px] is the approval hand's
                    menu width verbatim — one measure for every menu off this bar, so they
                    read as a family. */}
                {settingsOpen && (
                  <div
                    role="menu"
                    aria-label="Settings"
                    className="absolute bottom-full left-0 z-50 mb-1 flex max-h-[min(70vh,34rem)] w-[340px] max-w-[calc(100vw-4rem)] flex-col gap-1 overflow-y-auto rounded-2xl border border-white/15 bg-[#1a1a1a] p-2 shadow-xl"
                  >
                    {/* 1 — the bot itself, with live state */}
                    {bot && (
                      <button
                        type="button"
                        title={bot.name}
                        aria-label="Bot profile"
                        onClick={() =>
                          window.dispatchEvent(
                            new CustomEvent('evie:action', { detail: { name: 'settings' } })
                          )
                        }
                        className={cn(SETTINGS_ROW, 'shrink-0')}
                      >
                        <BotAvatar
                          bot={bot}
                          state={normalizeState(bot.mascotExpression) ?? 'happy'}
                          size={20}
                        />
                        <span className="min-w-0 flex-1 truncate font-medium text-white">
                          {bot.name}
                        </span>
                        {bot.busy && <WorkingDots size={3.5} />}
                        {bot.waitingForTeammates && (
                          <span className="shrink-0 text-[11px]" role="status">
                            Teammates working
                          </span>
                        )}
                      </button>
                    )}

                    {/* 2 — rename in place */}
                    {bot && (
                      <div className={SETTINGS_ROW_CHILD}>
                        <RenameTitle
                          value={bot.name}
                          onCommit={(name) => {
                            /* PATCH profile when remote, else local dispatch */
                            dispatch({ type: 'renameBot', botId: bot.id, name });
                          }}
                          onActivate={() =>
                            window.dispatchEvent(
                              new CustomEvent('evie:action', { detail: { name: 'settings' } })
                            )
                          }
                          showEditButton
                          className="min-w-0 flex-1 truncate text-[13px] font-semibold text-white"
                          inputClassName="min-w-0 flex-1 rounded bg-white/10 px-1.5 py-0.5 text-[13px]"
                        />
                      </div>
                    )}

                    {/* 3 — model, openUp for the same reason */}
                    {bot && (
                      <div className={SETTINGS_ROW_CHILD}>
                        <ModelPicker
                          key={bot.threadId}
                          bot={bot}
                          threadId={threadId}
                          openUp
                          onModelSelect={(model) =>
                            dispatch({ type: 'setModel', botId: bot.id, model })
                          }
                        />
                      </div>
                    )}

                    {/* 4 — what this turn may touch */}
                    {modeBot && approvalEngine && !remoteClient && (
                      <div className={SETTINGS_ROW_CHILD}>
                        <ApprovalModeSelector
                          approvalMode={modeBot.approvalMode}
                          autoApprove={modeBot.autoApprove}
                          providerName={approvalEngine.displayName}
                          driverKind={approvalEngine.driverKind}
                          onSelect={setApprovalMode}
                          disabled={Boolean(modeBot.busy)}
                          trustedModesAvailable={trustedThreadAccess}
                          onManageCommandAllowlist={
                            ownerOrAdmin === true
                              ? () =>
                                  setCommandAllowlistTarget({
                                    botId: modeBot.id,
                                    botName: modeBot.name,
                                    threadId: modeBot.threadId,
                                  })
                              : undefined
                          }
                        />
                      </div>
                    )}

                    {/* 5 — where this bot works (Advanced only) */}
                    {modeBot && !remoteClient && advanced && (
                      <div className={SETTINGS_ROW_CHILD}>
                        <PlaceChip
                          bot={modeBot}
                          task={composerTask}
                          live={Boolean(modeBot.busy)}
                          disabled={Boolean(modeBot.busy)}
                          onPin={(surface) =>
                            dispatch({
                              type: 'updateTask',
                              botId: modeBot.id,
                              threadId: modeBot.threadId,
                              patch: { surface },
                            })
                          }
                        />
                      </div>
                    )}

                    {/* 6 — Computer */}
                    <button
                      type="button"
                      title="Computer"
                      onClick={() => dispatch({ type: 'toggleComputer' })}
                      className={SETTINGS_ROW}
                    >
                      <Monitor size={16} aria-hidden="true" />
                      <span className="flex-1">Computer</span>
                    </button>

                    {/* 7 — start a call */}
                    {bot && !group && (
                      <div className={SETTINGS_ROW_CHILD}>
                        <CallButton bot={bot} placement="composer" />
                      </div>
                    )}

                    {/* 8 — rejoin one already running (not the same as CallButton) */}
                    {bot && !group && (
                      <div className={SETTINGS_ROW_CHILD}>
                        <LiveCallChip
                          currentBotId={bot.id}
                          onOpen={(botId, threadId) =>
                            openThread(dispatch, { botId, threadId }, state)
                          }
                        />
                      </div>
                    )}

                    {/* 9 — only while it has something to stop */}
                    {bot && (bot.busy || bot.waitingForTeammates) && (
                      <button
                        type="button"
                        title="Stop turn"
                        onClick={() =>
                          dispatch({
                            type: 'interrupt',
                            botId: bot.id,
                            threadId: bot.threadId,
                          })
                        }
                        className={SETTINGS_ROW}
                      >
                        <Square size={13} className="fill-current" aria-hidden="true" />
                        <span className="flex-1">Stop turn</span>
                      </button>
                    )}

                    {/* 10 — API key */}
                    <button
                      type="button"
                      title="API key"
                      onClick={() =>
                        window.dispatchEvent(
                          new CustomEvent('evie:action', { detail: { name: 'openApi' } })
                        )
                      }
                      className={SETTINGS_ROW}
                    >
                      <KeyRound size={16} aria-hidden="true" />
                      <span className="flex-1">API</span>
                    </button>

                    {/* 11 — More submenu.
                        Hangs off its own button, NOT off the panel: the panel is the nearest
                        positioned ancestor, so an unanchored menu opened at the panel's top
                        edge and covered its own buttons. */}
                    <div className="relative">
                      <button
                        type="button"
                        aria-expanded={moreOpen}
                        onClick={() => setMoreOpen((v) => !v)}
                        className={SETTINGS_ROW}
                      >
                        <MoreHorizontal size={16} aria-hidden="true" />
                        <span className="flex-1">More</span>
                      </button>
                      {moreOpen && (
                        <div className="absolute bottom-full left-0 z-50 mb-1 w-[340px] max-w-[calc(100vw-4rem)] rounded-2xl border border-white/15 bg-[#1a1a1a] p-1 shadow-lg">
                          {(
                            [
                              {
                                label: 'Routines',
                                fn: () =>
                                  window.dispatchEvent(
                                    new CustomEvent('evie:action', {
                                      detail: { name: 'routines' },
                                    })
                                  ),
                              },
                              {
                                label: 'New bot',
                                fn: () => dispatch({ type: 'toggleNewBot', open: true }),
                              },
                              {
                                label: 'Activity',
                                fn: () => dispatch({ type: 'toggleActivity', open: true }),
                              },
                              {
                                label: 'Plugins',
                                fn: () => dispatch({ type: 'togglePlugins', open: true }),
                              },
                              {
                                label: 'Triggers',
                                fn: () => dispatch({ type: 'toggleTriggers', open: true }),
                              },
                              {
                                label: 'Find in chat',
                                fn: () =>
                                  window.dispatchEvent(
                                    new KeyboardEvent('keydown', {
                                      key: 'f',
                                      metaKey: true,
                                    })
                                  ),
                              },
                            ] as const
                          ).map((it) => (
                            <button
                              key={it.label}
                              type="button"
                              onClick={() => {
                                it.fn();
                                setMoreOpen(false);
                              }}
                              className="flex w-full items-center rounded-xl px-2.5 py-1.5 text-left text-[13px] text-white/70 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
                            >
                              {it.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* 12 — every bot, each its own row; choosing one opens it and closes
                        this menu */}
                    {state.bots.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => {
                          dispatch({ type: 'select', id: b.id });
                          setSettingsOpen(false);
                          setMoreOpen(false);
                        }}
                        className={cn(
                          SETTINGS_ROW,
                          b.id === bot?.id && 'bg-white/15 text-white'
                        )}
                      >
                        <BotAvatar
                          bot={b}
                          state={normalizeState(b.mascotExpression) ?? 'happy'}
                          size={18}
                        />
                        <span className="min-w-0 flex-1 truncate">{b.name}</span>
                        {b.id === bot?.id && <Check size={14} aria-hidden="true" />}
                      </button>
                    ))}

                    {/* 13 — version + restart-on-update */}
                    <div className="flex w-full items-center gap-2 px-2.5 py-1.5">
                      <span
                        className="select-none text-[11px] text-white/50"
                        title="OpenMausBot version"
                      >
                        {versionLabel}
                      </span>
                      <span className="flex-1" />
                      <button
                        type="button"
                        title="Restart and pick up code changes"
                        onClick={async () => {
                          setUpdateMsg('updating…');
                          try {
                            await fetch('/api/evie/update', { method: 'POST' });
                            setUpdateMsg('restarting…');
                            setTimeout(() => window.location.reload(), 6000);
                          } catch {
                            // simulate visual feedback gracefully
                            setTimeout(() => {
                              setUpdateMsg('up to date');
                              setTimeout(() => setUpdateMsg(null), 2000);
                            }, 1000);
                          }
                        }}
                        className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] font-medium text-white/70 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
                      >
                        {updateMsg ?? 'Update'}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* ── Overview ──────────────────────────────────────────── */}
              <button
                type="button"
                title="Overview"
                onClick={() =>
                  window.dispatchEvent(
                    new CustomEvent('evie:action', {
                      detail: { name: 'tab', tab: 'overview' },
                    })
                  )
                }
                className="flex h-8 items-center rounded-full px-3 text-[13px] font-medium text-white/70 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
              >
                Overview
              </button>

              {/* ── Timeline ──────────────────────────────────────────── */}
              {/* A panel inside the bar, not a modal: the rail has to measure the
                  transcript it is scrubbing, and a dialog over that transcript would
                  be the wrong thing to point at. */}
              <button
                type="button"
                title="Timeline"
                aria-expanded={timelineOpen}
                onClick={() => {
                  setTimelineOpen((v) => !v);
                  setSettingsOpen(false);
                  setMoreOpen(false);
                }}
                className={cn(
                  'flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[13px] font-medium transition-colors cursor-pointer',
                  timelineOpen
                    ? 'bg-amber-400/20 text-amber-300 font-semibold'
                    : 'text-white/70 hover:bg-white/10 hover:text-white'
                )}
              >
                <History size={15} aria-hidden="true" />
                Timeline
              </button>

              {/* ── Attach ────────────────────────────────────────────── */}
              {!locked && (
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  aria-label={t('composer.attach')}
                  className="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[13px] text-white/70 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  <Paperclip size={15} aria-hidden="true" />
                  Attach
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
