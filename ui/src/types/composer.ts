export type MascotExpression = 'happy' | 'thinking' | 'busy' | 'listening' | 'sleepy' | 'alert' | 'curious';

export interface Bot {
  id: string;
  name: string;
  mascotExpression: MascotExpression;
  busy?: boolean;
  waitingForTeammates?: boolean;
  model: string;
  approvalMode: 'manual' | 'read-only' | 'auto';
  autoApprove: boolean;
  threadId: string;
  surface: 'terminal' | 'browser' | 'desktop' | 'scratchpad';
  avatarColor?: string;
  avatarIcon?: string;
  driverKind?: string;
}

export interface ApprovalEngine {
  displayName: string;
  driverKind: string;
}

export interface ComposerTask {
  surface?: string;
  id?: string;
}

export interface ComposerFile {
  id: string;
  name: string;
  size: number;
  type: string;
  url?: string;
}
