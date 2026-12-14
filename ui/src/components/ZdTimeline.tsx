import React, { useRef } from 'react';
import { History, ChevronLeft, ChevronRight, User, Bot, Clock } from 'lucide-react';
import { cn } from '../utils/cn';

export interface TimelineMessage {
  id: string;
  sender: 'user' | 'bot';
  senderName: string;
  text: string;
  timestamp: string;
  status?: 'delivered' | 'thinking' | 'checkpoint';
}

interface ZdTimelineProps {
  messages: TimelineMessage[];
  activeMessageId: string | null;
  setActiveMessageId: (id: string | null) => void;
  userName: string;
  className?: string;
}

export function ZdTimeline({
  messages,
  activeMessageId,
  setActiveMessageId,
  userName,
  className,
}: ZdTimelineProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  const scroll = (direction: 'left' | 'right') => {
    if (scrollRef.current) {
      const offset = direction === 'left' ? -180 : 180;
      scrollRef.current.scrollBy({ left: offset, behavior: 'smooth' });
    }
  };

  const activeIndex = messages.findIndex(m => m.id === activeMessageId);
  const activeMessage = messages[activeIndex] ?? messages[messages.length - 1];

  return (
    <div
      className={cn(
        'w-full flex flex-col gap-2 rounded-2xl bg-black/40 border border-white/10 p-2.5 backdrop-blur-md text-white select-none shadow-xl transition-all',
        className
      )}
    >
      {/* Top Header Row of the Timeline Rail */}
      <div className="flex items-center justify-between px-1 text-[11px] text-white/60">
        <div className="flex items-center gap-1.5 font-medium text-white/80">
          <History size={13} className="text-amber-400" />
          <span>Timeline Scrubber</span>
          <span className="text-[10px] text-white/40 font-mono">
            {messages.length} checkpoints
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => scroll('left')}
            className="p-1 rounded-full text-white/50 hover:text-white hover:bg-white/10 transition-colors"
            title="Scroll earlier"
          >
            <ChevronLeft size={13} />
          </button>
          <button
            type="button"
            onClick={() => scroll('right')}
            className="p-1 rounded-full text-white/50 hover:text-white hover:bg-white/10 transition-colors"
            title="Scroll later"
          >
            <ChevronRight size={13} />
          </button>
          <button
            type="button"
            onClick={() => setActiveMessageId(null)}
            className={cn(
              'ml-1 px-2 py-0.5 rounded-full text-[10px] font-medium transition-colors',
              activeMessageId === null
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                : 'text-white/50 hover:text-white hover:bg-white/10'
            )}
            title="Jump to live head"
          >
            Live
          </button>
        </div>
      </div>

      {/* Horizontal Rail of checkpoints */}
      <div
        ref={scrollRef}
        className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1 px-1 relative"
      >
        {messages.map((msg, idx) => {
          const isActive = msg.id === activeMessageId;
          const isBot = msg.sender === 'bot';

          return (
            <button
              key={msg.id}
              type="button"
              onClick={() => setActiveMessageId(isActive ? null : msg.id)}
              className={cn(
                'group relative flex items-center gap-2 px-2.5 py-1.5 rounded-xl border transition-all shrink-0 text-left cursor-pointer',
                isActive
                  ? 'bg-amber-500/25 border-amber-500/50 shadow-[0_0_12px_rgba(245,158,11,0.3)]'
                  : 'bg-white/[0.04] border-white/10 hover:bg-white/10 hover:border-white/20'
              )}
            >
              {/* Dot / Avatar indicator */}
              <div
                className={cn(
                  'size-5 rounded-full flex items-center justify-center shrink-0 text-[10px]',
                  isBot
                    ? 'bg-purple-500/30 text-purple-200'
                    : 'bg-blue-500/30 text-blue-200'
                )}
              >
                {isBot ? <Bot size={11} /> : <User size={11} />}
              </div>

              {/* Message excerpt */}
              <div className="flex flex-col max-w-[130px]">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-medium text-white/90 truncate">
                    {msg.sender === 'bot' ? userName : 'You'}
                  </span>
                  <span className="text-[9px] text-white/40">{msg.timestamp}</span>
                </div>
                <span className="text-[10px] text-white/60 truncate group-hover:text-white/80">
                  {msg.text}
                </span>
              </div>

              {/* Active glow dot */}
              {isActive && (
                <span className="absolute -top-1 -right-1 size-2 rounded-full bg-amber-400 animate-pulse" />
              )}
            </button>
          );
        })}
      </div>

      {/* Active Checkpoint Detail Bar if selected */}
      {activeMessage && activeMessageId !== null && (
        <div className="mt-0.5 px-2 py-1.5 rounded-xl bg-white/[0.03] border border-white/5 flex items-center justify-between text-[11px] text-white/70">
          <div className="flex items-center gap-2 truncate">
            <span className="text-amber-400 font-medium">Checkpoint:</span>
            <span className="text-white/90 truncate">"{activeMessage.text}"</span>
          </div>
          <span className="shrink-0 text-[10px] text-white/40 flex items-center gap-1 font-mono">
            <Clock size={10} />
            {activeMessage.timestamp}
          </span>
        </div>
      )}
    </div>
  );
}
