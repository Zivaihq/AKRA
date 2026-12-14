import { useMemo } from "react";
import { format } from "date-fns";
import { StatusReportImpact, StatusType } from "./status.types";

export function useStatusBlocksLabels() {
  return useMemo(
    () => ({
      ariaStatusTracker: "Timeline",
      ariaDayStatus: (dayIndex: number) => `Day ${dayIndex}`,
      formatDateShort: (date: Date) => {
        try {
          return format(date, "EEE, MMM d, yyyy");
        } catch {
          return date.toLocaleDateString();
        }
      },
      formatDateRange: (from: Date, to?: Date) => {
        try {
          if (!to) return `From ${format(from, "MMM d, h:mm a")}`;
          return `${format(from, "h:mm a")} – ${format(to, "h:mm a")}`;
        } catch {
          return from.toLocaleDateString();
        }
      },
      clickAgainToUnpin: "Click bar to unpin",
      ongoing: "Active",
      durationAcross: (duration: string) => `Duration: ${duration}`,
      componentImpact: {
        none: "Active Session",
        minor: "Active Session",
        major: "Active Session",
        critical: "Active Session",
      } as Record<StatusReportImpact, string>,
      requestStatus: {
        success: "Primary Window",
        degraded: "Secondary Window",
        error: "Secondary Window",
        info: "Primary Window",
        empty: "No Recorded Time",
      } as Record<StatusType, string>,
    }),
    []
  );
}

export default useStatusBlocksLabels;
