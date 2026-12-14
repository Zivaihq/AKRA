"use client";

import { useStatusBlocksLabels } from "./status-bar-utils/status-i18n";
import type {
  StatusBarData,
  StatusEventType,
  StatusReportImpact,
  StatusType,
} from "./status-bar-utils/status.types";
import { statusColors } from "./status-bar-utils/status.utils";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "./status-bar-utils/hover-card";
import { Separator } from "./separator";
import { Skeleton } from "./skeleton";
import { useMediaQuery } from "./status-bar-utils/use-media-query";
import { cn } from "../../utils/cn";
import { formatDistanceStrict } from "date-fns";
import { forwardRef, useCallback, useEffect, useRef, useState } from "react";
import { Clock, Bot, User } from "lucide-react";

interface StatusBarProps {
  data: StatusBarData[];
  renderCard?: (
    data: StatusBarData["card"][number],
    index: number,
  ) => React.ReactNode;
  renderBar?: (
    data: StatusBarData["bar"][number],
    index: number,
  ) => React.ReactNode;
  renderEvent?: (
    data: StatusBarData["events"][number],
    index: number,
  ) => React.ReactNode;
  /**
   * Optional Radix Portal container for the day hover-card. Defaults to
   * `document.body`. Pass a ref when the bar is rendered inside a scoped
   * subtree (e.g. a status-page preview that overrides `--radius` and other
   * CSS vars on a wrapper) so the portaled card inherits the same context.
   */
  container?: HTMLElement | null;
}

interface UseStatusBarProps {
  dataLength: number;
  isTouch: boolean;
}

type InteractionType = "pin" | "hover" | "focus" | null;

/**
 * useStatusBar - Headless hook for managing status bar interactions and keyboard navigation
 */
function useStatusBar({ dataLength, isTouch }: UseStatusBarProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [interactionType, setInteractionType] = useState<InteractionType>(null);
  const buttonRefs = useRef<(HTMLElement | null)[]>([]);
  const hoverTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Clear hover timeout on unmount
  useEffect(() => {
    return () => {
      if (hoverTimeoutRef.current) {
        clearTimeout(hoverTimeoutRef.current);
      }
    };
  }, []);

  // Handle clicks outside to close pinned card
  useEffect(() => {
    if (interactionType !== "pin" || activeIndex === null) return;

    const handleOutsideClick = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setActiveIndex(null);
        setInteractionType(null);
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [interactionType, activeIndex]);

  const clearHoverTimeout = useCallback(() => {
    if (hoverTimeoutRef.current) {
      clearTimeout(hoverTimeoutRef.current);
      hoverTimeoutRef.current = null;
    }
  }, []);

  const interactionTypeRef = useRef<InteractionType>(null);
  useEffect(() => {
    interactionTypeRef.current = interactionType;
  }, [interactionType]);

  const handleClick = useCallback(
    (index: number) => {
      clearHoverTimeout();
      setActiveIndex((prev) => {
        if (prev === index && interactionTypeRef.current === "pin") {
          setInteractionType(null);
          return null;
        }
        setInteractionType("pin");
        return index;
      });
    },
    [clearHoverTimeout],
  );

  const handleHoverStart = useCallback(
    (index: number) => {
      if (isTouch) return;

      clearHoverTimeout();
      setActiveIndex(index);
      setInteractionType("hover");
    },
    [isTouch, clearHoverTimeout],
  );

  const handleHoverEnd = useCallback(() => {
    if (interactionType !== "hover") return;

    hoverTimeoutRef.current = setTimeout(() => {
      setActiveIndex(null);
      setInteractionType(null);
    }, 100);
  }, [interactionType]);

  const handleFocus = useCallback((index: number) => {
    setActiveIndex(index);
    setInteractionType("focus");
  }, []);

  const handleBlur = useCallback((e: React.FocusEvent) => {
    const relatedTarget = e.relatedTarget as HTMLElement;
    const isMovingToAnotherBar =
      relatedTarget &&
      relatedTarget.closest('[role="toolbar"]') === containerRef.current &&
      relatedTarget.getAttribute("role") === "button";

    if (!isMovingToAnotherBar) {
      setActiveIndex(null);
      setInteractionType(null);
    }
  }, []);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent, currentIndex: number) => {
      switch (e.key) {
        case "Escape":
          e.preventDefault();
          setActiveIndex(null);
          setInteractionType(null);
          clearHoverTimeout();
          buttonRefs.current[currentIndex]?.blur();
          break;

        case "ArrowLeft":
          e.preventDefault();
          {
            const newIndex =
              currentIndex > 0 ? currentIndex - 1 : dataLength - 1;
            buttonRefs.current[newIndex]?.focus();
          }
          break;

        case "ArrowRight":
          e.preventDefault();
          {
            const newIndex =
              currentIndex < dataLength - 1 ? currentIndex + 1 : 0;
            buttonRefs.current[newIndex]?.focus();
          }
          break;

        case "ArrowUp":
          e.preventDefault();
          {
            const prevMonitor = containerRef.current?.closest(
              '[data-slot="status-component"]',
            )?.previousElementSibling;
            if (prevMonitor) {
              const prevBar = prevMonitor.querySelector('[role="toolbar"]');
              if (prevBar) {
                const prevButtons = prevBar.querySelectorAll('[role="button"]');
                const targetButton = prevButtons[currentIndex] as HTMLElement;
                targetButton?.focus();
              }
            }
          }
          break;

        case "ArrowDown":
          e.preventDefault();
          {
            const nextMonitor = containerRef.current?.closest(
              '[data-slot="status-component"]',
            )?.nextElementSibling;
            if (nextMonitor) {
              const nextBar = nextMonitor.querySelector('[role="toolbar"]');
              if (nextBar) {
                const nextButtons = nextBar.querySelectorAll('[role="button"]');
                const targetButton = nextButtons[currentIndex] as HTMLElement;
                targetButton?.focus();
              }
            }
          }
          break;

        case "Enter":
        case " ":
          e.preventDefault();
          handleClick(currentIndex);
          break;
      }
    },
    [dataLength, clearHoverTimeout, handleClick],
  );

  const setButtonRef = useCallback((index: number, el: HTMLElement | null) => {
    buttonRefs.current[index] = el;
  }, []);

  return {
    activeIndex,
    isOpen: activeIndex !== null,
    interactionType,
    containerRef,
    handlers: {
      onClick: handleClick,
      onHoverStart: handleHoverStart,
      onHoverEnd: handleHoverEnd,
      onHoverCardEnter: clearHoverTimeout,
      onHoverCardLeave: () => {
        setActiveIndex(null);
        setInteractionType(null);
      },
      onFocus: handleFocus,
      onBlur: handleBlur,
      onKeyDown: handleKeyDown,
    },
    setButtonRef,
  };
}

/**
 * StatusBar - Interactive uptime timeline with keyboard navigation and hover cards
 */
export function StatusBar({
  data,
  renderCard,
  renderBar,
  renderEvent,
  container,
}: StatusBarProps) {
  const labels = useStatusBlocksLabels();
  const isTouch = useMediaQuery("(hover: none)");
  const { activeIndex, interactionType, containerRef, handlers, setButtonRef } =
    useStatusBar({
      dataLength: data.length,
      isTouch,
    });

  return (
    <div
      ref={containerRef}
      className="flex h-[42px] w-full items-end gap-1 px-1 py-1"
      data-slot="status-bar"
      role="toolbar"
      aria-label={labels.ariaStatusTracker}
    >
      {data.map((item, index) => {
        const isActive = activeIndex === index;
        const isPinned = isActive && interactionType === "pin";

        return (
          <StatusBarItem
            key={item.day}
            ref={(el) => setButtonRef(index, el)}
            index={index}
            item={item}
            isActive={isActive}
            isPinned={isPinned}
            isTouch={isTouch}
            isLastItem={index === data.length - 1}
            handlers={handlers}
            renderCard={renderCard}
            renderBar={renderBar}
            renderEvent={renderEvent}
            container={container}
          />
        );
      })}
    </div>
  );
}
StatusBar.displayName = "StatusBar";

interface StatusBarItemProps {
  index: number;
  item: StatusBarData;
  isActive: boolean;
  isPinned: boolean;
  isTouch: boolean;
  isLastItem: boolean;
  handlers: ReturnType<typeof useStatusBar>["handlers"];
  renderCard?: StatusBarProps["renderCard"];
  renderBar?: StatusBarProps["renderBar"];
  renderEvent?: StatusBarProps["renderEvent"];
  container?: StatusBarProps["container"];
}

const StatusBarItem = forwardRef<HTMLDivElement, StatusBarItemProps>(
  (
    {
      index,
      item,
      isActive,
      isPinned,
      isTouch,
      isLastItem,
      handlers,
      renderCard,
      renderBar,
      renderEvent,
      container,
    },
    ref,
  ) => {
    const labels = useStatusBlocksLabels();
    return (
      <HoverCard openDelay={0} closeDelay={0} open={isActive}>
        <HoverCardTrigger asChild>
          <div
            ref={ref}
            className="group relative flex h-full flex-1 cursor-pointer flex-col rounded-md outline-none transition-all hover:opacity-100 hover:scale-y-105 focus-visible:opacity-100 focus-visible:ring-1 focus-visible:ring-white/40 aria-pressed:opacity-100"
            onClick={() => handlers.onClick(index)}
            onFocus={() => handlers.onFocus(index)}
            onBlur={handlers.onBlur}
            onMouseEnter={() => handlers.onHoverStart(index)}
            onMouseLeave={handlers.onHoverEnd}
            onKeyDown={(e) => handlers.onKeyDown(e, index)}
            tabIndex={isLastItem && !isActive ? 0 : isActive ? 0 : -1}
            role="button"
            aria-label={labels.ariaDayStatus(index + 1)}
            aria-pressed={isPinned}
            aria-expanded={isActive}
            data-slot="status-bar-item"
          >
            <div className="flex h-full w-full flex-col overflow-hidden rounded-md bg-white/[0.08] p-0.5">
              {/* Single uniform bar: one bar must be one color */}
              {(() => {
                const primarySegment = item.bar && item.bar.length > 0 ? item.bar[0] : { status: "success" as const, height: 100 };
                const barColor = statusColors[primarySegment.status] || "#FFFFFF";
                if (renderBar) {
                  return renderBar({ ...primarySegment, height: 100 }, 0);
                }
                return (
                  <div
                    key={`${item.day}-${primarySegment.status}`}
                    className="w-full h-full transition-all rounded-xs"
                    style={{
                      backgroundColor: barColor,
                      boxShadow: isActive
                        ? `0 0 10px ${barColor}80`
                        : undefined,
                    }}
                  />
                );
              })()}
            </div>
          </div>
        </HoverCardTrigger>
        <HoverCardContent
          side="top"
          align="center"
          className="w-auto min-w-[140px] max-w-[210px] p-0 border border-white/15 bg-[#12141a]/95 text-white backdrop-blur-xl shadow-xl rounded-lg"
          container={container}
          onMouseEnter={handlers.onHoverCardEnter}
          onMouseLeave={handlers.onHoverCardLeave}
          onPointerDownOutside={(e) => {
            if (isTouch) {
              e.preventDefault();
            }
          }}
        >
          <StatusBarCard
            item={item}
            isPinned={isPinned}
            isTouch={isTouch}
            renderCard={renderCard}
            renderEvent={renderEvent}
          />
        </HoverCardContent>
      </HoverCard>
    );
  },
);
StatusBarItem.displayName = "StatusBarItem";

export interface StatusBarCardProps {
  item: StatusBarData;
  isPinned?: boolean;
  isTouch?: boolean;
  renderCard?: StatusBarProps["renderCard"];
  renderEvent?: StatusBarProps["renderEvent"];
}

const fallbackTimelineMessages: Array<{ sender: 'ai' | 'user'; text: string }> = [
  { sender: 'user', text: "Initialize voice agent with live transcription" },
  { sender: 'ai', text: "Voice pipeline active. Ambient filter engaged." },
  { sender: 'user', text: "Switch background theme to macOS aurora glass" },
  { sender: 'ai', text: "Applied macOS aurora gradient with 50px blur." },
  { sender: 'user', text: "Check timeline checkpoints and system status" },
  { sender: 'ai', text: "34 operational checkpoints indexed and verified." },
  { sender: 'user', text: "Run audio energy analysis on microphone stream" },
  { sender: 'ai', text: "Microphone RMS peak stable at -18dB." },
  { sender: 'user', text: "Review token context window and parameters" },
  { sender: 'ai', text: "Context utilization at 14.2% across active session." },
  { sender: 'user', text: "Refine spotlight bar typography and layout" },
  { sender: 'ai', text: "Updated drawer actions to vertical stack without separators." },
  { sender: 'user', text: "Test voice call session with animated robot head" },
  { sender: 'ai', text: "Live voice session connected with synchronized mouth energy." },
  { sender: 'user', text: "Inspect checkpoint timeline history" },
  { sender: 'ai', text: "Timeline history scrubber rendered with hover previews." },
  { sender: 'user', text: "Optimize hover card size and reduce clutter" },
  { sender: 'ai', text: "Hover card streamlined to show date, time, and message." },
];

function getTimelineItemMessage(item: StatusBarData): { sender: 'ai' | 'user'; text: string } {
  if (item.message) return item.message;
  let hash = 0;
  for (let i = 0; i < item.day.length; i++) {
    hash = (hash << 5) - hash + item.day.charCodeAt(i);
    hash |= 0;
  }
  const index = Math.abs(hash) % fallbackTimelineMessages.length;
  return fallbackTimelineMessages[index];
}

/**
 * StatusBarCard - Hover card content showing only time, date, and AI/user message
 */
export function StatusBarCard({
  item,
}: StatusBarCardProps) {
  const labels = useStatusBlocksLabels();
  const msg = getTimelineItemMessage(item);

  return (
    <div data-slot="status-bar-card" className="p-2 min-w-[150px] max-w-[220px] flex flex-col gap-1.5">
      {/* Time & Date Header */}
      <div className="flex items-center justify-between gap-1.5">
        <span className="text-[10px] font-semibold text-white/95 leading-tight">
          {labels.formatDateShort(new Date(item.day))}
        </span>
        <span className="font-mono text-[8.5px] text-white/75 bg-white/10 px-1.5 py-0.5 rounded flex items-center gap-1 leading-none shrink-0">
          <Clock className="w-2.5 h-2.5 text-white/40" />
          <span>{item.timeRange || "09:00 – 18:30"}</span>
        </span>
      </div>

      {/* AI Message or User Message */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-1">
          {msg.sender === 'ai' ? (
            <span className="inline-flex items-center gap-1 text-[8.5px] font-medium text-emerald-300 bg-emerald-500/15 border border-emerald-500/25 px-1.5 py-0.5 rounded leading-none">
              <Bot className="w-2.5 h-2.5 text-emerald-400" />
              AI
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[8.5px] font-medium text-sky-300 bg-sky-500/15 border border-sky-500/25 px-1.5 py-0.5 rounded leading-none">
              <User className="w-2.5 h-2.5 text-sky-400" />
              User
            </span>
          )}
        </div>
        <p className="text-[9.5px] text-white/85 leading-snug break-words">
          {msg.text}
        </p>
      </div>
    </div>
  );
}
StatusBarCard.displayName = "StatusBarCard";


/**
 * StatusBarSkeleton - Loading skeleton for StatusBar
 */
export function StatusBarSkeleton({
  className,
  ...props
}: React.ComponentProps<typeof Skeleton>) {
  return (
    <Skeleton
      className={cn("bg-white/10 h-[36px] w-full rounded-lg", className)}
      {...props}
    />
  );
}
StatusBarSkeleton.displayName = "StatusBarSkeleton";

/**
 * StatusBarContent - Internal component for status breakdown rows
 */
function StatusBarContent({
  status,
  value,
  impact,
}: {
  status: StatusType;
  value: string;
  impact?: StatusReportImpact;
}) {
  const labels = useStatusBlocksLabels();
  return (
    <div className="flex items-center justify-between gap-1.5 text-[9.5px] leading-tight" data-slot="status-bar-content">
      <div className="flex items-center gap-1.5 min-w-0">
        <div
          className="h-1.5 w-1.5 rounded-full shadow-xs shrink-0"
          style={{
            backgroundColor: statusColors[status],
          }}
        />
        <div className="text-[9.5px] text-white/85 font-medium truncate">
          {impact
            ? labels.componentImpact[impact]
            : labels.requestStatus[status]}
        </div>
      </div>
      <div className="text-white/70 font-mono text-[8.5px] tracking-tight bg-white/5 px-1 py-0.5 rounded shrink-0">
        {value}
      </div>
    </div>
  );
}
StatusBarContent.displayName = "StatusBarContent";

/**
 * StatusBarEvent - Event timing badge
 */
export function StatusBarEvent({
  name,
  from,
  to,
  type,
  timeRange,
  isAggregated,
  status: statusProp,
}: {
  name: string;
  from?: Date | null;
  to?: Date | null;
  type: StatusEventType;
  timeRange?: string;
  isAggregated?: boolean;
  status?: Exclude<StatusType, "empty">;
}) {
  const labels = useStatusBlocksLabels();
  if (!from) return null;

  const status =
    statusProp ??
    (type === "incident" ? "degraded" : "success");

  return (
    <div className="group relative text-[9px] leading-tight" data-slot="status-bar-event">
      <div className="text-white/90 flex items-center gap-1.5">
        <div
          className="h-1.5 w-1.5 shrink-0 rounded-full"
          style={{
            backgroundColor: statusColors[status],
          }}
        />
        <div className="truncate font-medium text-white text-[9.5px]">{name}</div>
      </div>
      <div className="text-white/60 mt-0.5 text-[8.5px] pl-3 font-mono flex items-center justify-between gap-1">
        <span className="truncate">{timeRange || labels.formatDateRange(from, to ?? undefined)}</span>
        <span className="text-white/80 ml-1 font-medium shrink-0">
          {formatDuration({ from, to, name, type, isAggregated, labels })}
        </span>
      </div>
    </div>
  );
}
StatusBarEvent.displayName = "StatusBarEvent";

const formatDuration = ({
  from,
  to,
  isAggregated,
  labels,
}: React.ComponentProps<typeof StatusBarEvent> & {
  labels: ReturnType<typeof useStatusBlocksLabels>;
}) => {
  if (!from) return null;
  if (!to) return labels.ongoing;
  const duration = formatDistanceStrict(from, to);
  if (isAggregated) return labels.durationAcross(duration);
  if (duration === "0 seconds") return null;
  return duration;
};

export default StatusBar;
