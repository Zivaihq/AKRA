export type StatusType = "success" | "degraded" | "error" | "info" | "empty";

export type StatusEventType = "incident" | "report" | "maintenance";

export type StatusReportImpact = "none" | "minor" | "major" | "critical";

export interface StatusBarSegment {
  status: StatusType;
  height: number;
}

export interface StatusBarCardItem {
  status: StatusType;
  value: string;
  impact?: StatusReportImpact;
  timeRange?: string;
}

export interface StatusBarEventItem {
  id: string;
  name: string;
  type: StatusEventType;
  from?: Date | null;
  to?: Date | null;
  timeRange?: string;
  isAggregated?: boolean;
  status?: Exclude<StatusType, "empty">;
}

export interface StatusBarMessage {
  sender: 'ai' | 'user';
  text: string;
}

export interface StatusBarData {
  day: string;
  timeRange?: string;
  bar: StatusBarSegment[];
  card: StatusBarCardItem[];
  events: StatusBarEventItem[];
  message?: StatusBarMessage;
}
