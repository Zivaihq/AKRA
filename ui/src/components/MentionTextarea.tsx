import React, { useState, useEffect, useRef } from 'react';
import { cn } from '../utils/cn';
import { Users, Target, History, BookOpen, Settings, Paperclip, Sparkles } from 'lucide-react';

export interface PeerItem {
  id: string;
  name: string;
  role?: string;
  avatar?: string;
}

interface MentionTextareaProps {
  wrapperClassName?: string;
  inputRef?: React.RefObject<HTMLTextAreaElement | null>;
  peers?: PeerItem[];
  everyone?: boolean;
  dir?: string;
  rows?: number;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
  onPaste?: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  onKeyUp?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onClick?: (e: React.MouseEvent<HTMLTextAreaElement>) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  disabled?: boolean;
  'aria-busy'?: boolean | 'true' | 'false';
  placeholder?: string;
  'aria-label'?: string;
  className?: string;
}

const DEFAULT_SLASH_COMMANDS = [
  { id: 'goal', name: '/goal', desc: 'Set or update an agent goal', icon: Target },
  { id: 'overview', name: '/overview', desc: 'View assistant capabilities & session info', icon: BookOpen },
  { id: 'timeline', name: '/timeline', desc: 'Inspect checkpoint history & transcripts', icon: History },
  { id: 'settings', name: '/settings', desc: 'Tune voice beams and display preferences', icon: Settings },
  { id: 'attach', name: '/attach', desc: 'Attach files and documents', icon: Paperclip },
];

export function MentionTextarea({
  wrapperClassName,
  inputRef: externalRef,
  peers = [],
  everyone = false,
  dir = 'auto',
  rows = 1,
  value,
  onChange,
  onPaste,
  onKeyUp,
  onClick,
  onKeyDown,
  disabled,
  'aria-busy': ariaBusy,
  placeholder,
  'aria-label': ariaLabel,
  className,
}: MentionTextareaProps) {
  const localRef = useRef<HTMLTextAreaElement | null>(null);
  const activeRef = externalRef || localRef;

  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [slashQuery, setSlashQuery] = useState<string | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);

  // Auto resize height up to max-h-[140px]
  useEffect(() => {
    const el = activeRef.current;
    if (el) {
      el.style.height = 'auto';
      const scrollH = el.scrollHeight;
      el.style.height = `${Math.min(scrollH, 140)}px`;
    }
  }, [value, activeRef]);

  // Detect @ or / trigger
  const handleInternalChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const text = e.target.value;
    const caret = e.target.selectionStart ?? text.length;
    const textBeforeCaret = text.slice(0, caret);

    // Check for @mention
    const atMatch = textBeforeCaret.match(/@([a-zA-Z0-9_-]*)$/);
    if (atMatch) {
      setMentionQuery(atMatch[1]);
      setSlashQuery(null);
      setSelectedIndex(0);
    } else {
      setMentionQuery(null);
    }

    // Check for /command
    const slashMatch = textBeforeCaret.match(/^\/([a-zA-Z0-9_-]*)$/);
    if (slashMatch) {
      setSlashQuery(slashMatch[1]);
      setMentionQuery(null);
      setSelectedIndex(0);
    } else {
      setSlashQuery(null);
    }

    onChange(e);
  };

  const filteredPeers = peers.filter(p =>
    mentionQuery !== null ? p.name.toLowerCase().includes(mentionQuery.toLowerCase()) : true
  );

  const filteredSlash = DEFAULT_SLASH_COMMANDS.filter(s =>
    slashQuery !== null ? s.name.toLowerCase().includes(`/${slashQuery}`.toLowerCase()) : true
  );

  const applyMention = (name: string) => {
    if (!activeRef.current) return;
    const text = value;
    const caret = activeRef.current.selectionStart ?? text.length;
    const textBeforeCaret = text.slice(0, caret);
    const textAfterCaret = text.slice(caret);
    const replaced = textBeforeCaret.replace(/@([a-zA-Z0-9_-]*)$/, `@${name} `);
    const updated = replaced + textAfterCaret;

    // Trigger synthetic change
    const target = activeRef.current;
    target.value = updated;
    onChange({ target } as React.ChangeEvent<HTMLTextAreaElement>);
    setMentionQuery(null);
    requestAnimationFrame(() => {
      target.focus();
      target.setSelectionRange(replaced.length, replaced.length);
    });
  };

  const applySlash = (command: string) => {
    if (!activeRef.current) return;
    const target = activeRef.current;
    const updated = `${command} `;
    target.value = updated;
    onChange({ target } as React.ChangeEvent<HTMLTextAreaElement>);
    setSlashQuery(null);
    requestAnimationFrame(() => {
      target.focus();
      target.setSelectionRange(updated.length, updated.length);
    });
  };

  const handleInternalKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionQuery !== null && filteredPeers.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex(prev => (prev + 1) % filteredPeers.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex(prev => (prev - 1 + filteredPeers.length) % filteredPeers.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const chosen = filteredPeers[selectedIndex];
        if (chosen) applyMention(chosen.name);
        return;
      }
      if (e.key === 'Escape') {
        setMentionQuery(null);
        return;
      }
    }

    if (slashQuery !== null && filteredSlash.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex(prev => (prev + 1) % filteredSlash.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex(prev => (prev - 1 + filteredSlash.length) % filteredSlash.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const chosen = filteredSlash[selectedIndex];
        if (chosen) applySlash(chosen.name);
        return;
      }
      if (e.key === 'Escape') {
        setSlashQuery(null);
        return;
      }
    }

    onKeyDown?.(e);
  };

  return (
    <div className={cn('relative w-full', wrapperClassName)}>
      <textarea
        ref={activeRef}
        dir={dir}
        rows={rows}
        value={value}
        onChange={handleInternalChange}
        onPaste={onPaste}
        onKeyUp={onKeyUp}
        onClick={onClick}
        onKeyDown={handleInternalKeyDown}
        disabled={disabled}
        aria-busy={ariaBusy}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={className}
      />

      {/* Mention suggestions popover */}
      {mentionQuery !== null && filteredPeers.length > 0 && (
        <div className="absolute left-2 right-2 bottom-full mb-2 z-50 rounded-xl bg-black/90 border border-white/15 p-1.5 shadow-2xl backdrop-blur-xl animate-in fade-in zoom-in-95 duration-100">
          <div className="px-2 py-1 text-[10px] font-semibold text-white/40 uppercase tracking-wider flex items-center gap-1">
            <Users size={11} />
            <span>Peers & Assistants</span>
          </div>
          <div className="flex flex-col gap-0.5 max-h-40 overflow-y-auto">
            {filteredPeers.map((peer, idx) => (
              <button
                key={peer.id}
                type="button"
                onMouseDown={e => {
                  e.preventDefault();
                  applyMention(peer.name);
                }}
                className={cn(
                  'flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs text-left transition-colors cursor-pointer',
                  idx === selectedIndex
                    ? 'bg-amber-500/25 text-amber-200 border border-amber-500/30'
                    : 'text-white/80 hover:bg-white/10 hover:text-white'
                )}
              >
                <span className="size-5 rounded-full bg-white/10 flex items-center justify-center text-[10px] text-amber-300 font-semibold">
                  {peer.name[0]}
                </span>
                <div className="flex flex-col">
                  <span className="font-medium text-white">{peer.name}</span>
                  {peer.role && <span className="text-[10px] text-white/50">{peer.role}</span>}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Slash command suggestions popover */}
      {slashQuery !== null && filteredSlash.length > 0 && (
        <div className="absolute left-2 right-2 bottom-full mb-2 z-50 rounded-xl bg-black/90 border border-white/15 p-1.5 shadow-2xl backdrop-blur-xl animate-in fade-in zoom-in-95 duration-100">
          <div className="px-2 py-1 text-[10px] font-semibold text-white/40 uppercase tracking-wider flex items-center gap-1">
            <Sparkles size={11} className="text-amber-400" />
            <span>Slash Commands</span>
          </div>
          <div className="flex flex-col gap-0.5 max-h-48 overflow-y-auto">
            {filteredSlash.map((cmd, idx) => {
              const Icon = cmd.icon;
              return (
                <button
                  key={cmd.id}
                  type="button"
                  onMouseDown={e => {
                    e.preventDefault();
                    applySlash(cmd.name);
                  }}
                  className={cn(
                    'flex items-center gap-2.5 px-2 py-1.5 rounded-lg text-xs text-left transition-colors cursor-pointer',
                    idx === selectedIndex
                      ? 'bg-amber-500/25 text-amber-200 border border-amber-500/30'
                      : 'text-white/80 hover:bg-white/10 hover:text-white'
                  )}
                >
                  <div className="size-6 rounded-md bg-white/10 flex items-center justify-center text-amber-300">
                    <Icon size={13} />
                  </div>
                  <div className="flex flex-col">
                    <span className="font-mono font-medium text-white">{cmd.name}</span>
                    <span className="text-[10px] text-white/50">{cmd.desc}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
