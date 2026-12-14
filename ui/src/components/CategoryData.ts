export interface CommandItem {
  id: string;
  title: string;
  subtitle?: string;
  category: 'applications' | 'files' | 'actions' | 'clipboard' | 'ai';
  shortcut?: string;
  iconType?: string;
  actionText?: string;
  meta?: string;
}

export const APPLICATIONS: CommandItem[] = [
  { id: 'app-finder', title: 'Finder', subtitle: 'System file manager', category: 'applications', shortcut: '⌘ O', iconType: 'finder', meta: 'macOS Core' },
  { id: 'app-safari', title: 'Safari', subtitle: 'Web Browser · Version 18.2', category: 'applications', shortcut: '⌘ ↵', iconType: 'safari', meta: 'Default Browser' },
  { id: 'app-terminal', title: 'Terminal', subtitle: 'Zsh shell console', category: 'applications', shortcut: '⌘ T', iconType: 'terminal', meta: 'Developer Tools' },
  { id: 'app-vscode', title: 'Visual Studio Code', subtitle: 'Code editor & workspace', category: 'applications', shortcut: '⌘ C', iconType: 'code', meta: 'Editor' },
  { id: 'app-figma', title: 'Figma', subtitle: 'Interface & vector design tool', category: 'applications', shortcut: '⌘ F', iconType: 'figma', meta: 'Design' },
  { id: 'app-notes', title: 'Notes', subtitle: 'iCloud quick notes & memos', category: 'applications', shortcut: '⌘ N', iconType: 'notes', meta: 'Productivity' },
  { id: 'app-slack', title: 'Slack', subtitle: 'Workspace communication', category: 'applications', shortcut: '⌘ S', iconType: 'slack', meta: 'Messaging' },
  { id: 'app-settings', title: 'System Settings', subtitle: 'macOS Preferences & Network', category: 'applications', shortcut: '⌘ ,', iconType: 'settings', meta: 'System' },
];

export const FILES: CommandItem[] = [
  { id: 'file-1', title: 'Design_System_Tokens.fig', subtitle: '~/Documents/Projects/UI · 4.2 MB', category: 'files', shortcut: '↵', iconType: 'figma', meta: 'Figma Document' },
  { id: 'file-2', title: 'Quarterly_Roadmap_2026.pdf', subtitle: '~/Downloads · 840 KB', category: 'files', shortcut: '↵', iconType: 'pdf', meta: 'PDF Document' },
  { id: 'file-3', title: 'SpotlightBar.tsx', subtitle: '~/src/components/ · 6.1 KB', category: 'files', shortcut: '↵', iconType: 'code', meta: 'TypeScript Component' },
  { id: 'file-4', title: 'Screenshot 2026-10-08.png', subtitle: '~/Desktop · 1.4 MB', category: 'files', shortcut: '↵', iconType: 'image', meta: 'PNG Image' },
  { id: 'file-5', title: 'Product_Sprint_Notes.md', subtitle: '~/Notes · Yesterday at 4:32 PM', category: 'files', shortcut: '↵', iconType: 'markdown', meta: 'Markdown Note' },
  { id: 'file-6', title: 'theme-tokens.json', subtitle: '~/config/tokens · 18.5 KB', category: 'files', shortcut: '↵', iconType: 'code', meta: 'JSON Config' },
];

export const ACTIONS: CommandItem[] = [
  { id: 'act-screenshot', title: 'Capture Area Screenshot', subtitle: 'Save selection to clipboard & desktop', category: 'actions', shortcut: '⇧ ⌘ 4', iconType: 'camera', meta: 'Quick Utility' },
  { id: 'act-dark-mode', title: 'Toggle Appearance', subtitle: 'Switch between Light & Dark themes', category: 'actions', shortcut: '⌥ ⌘ T', iconType: 'sun-moon', meta: 'Display' },
  { id: 'act-lock', title: 'Lock Screen', subtitle: 'Secure macOS workstation immediately', category: 'actions', shortcut: '⌃ ⌘ Q', iconType: 'lock', meta: 'Security' },
  { id: 'act-dev-server', title: 'Restart Development Server', subtitle: 'Clean cache & restart Vite port 3000', category: 'actions', shortcut: '⌘ R', iconType: 'refresh', meta: 'Developer' },
  { id: 'act-empty-trash', title: 'Empty Trash', subtitle: 'Permanently remove deleted files', category: 'actions', shortcut: '⌥ ⇧ ⌘ ⌫', iconType: 'trash', meta: 'Storage' },
  { id: 'act-mute-sound', title: 'Toggle System Mute', subtitle: 'Turn audio effects on or off', category: 'actions', shortcut: '⌥ ⌘ M', iconType: 'volume', meta: 'Audio' },
];

export const CLIPBOARD: CommandItem[] = [
  { id: 'clip-1', title: 'https://github.com/developer/spotlight-bar', subtitle: 'Copied from browser · 2 mins ago', category: 'clipboard', shortcut: '⌘ C', iconType: 'link', meta: 'Web URL' },
  { id: 'clip-2', title: 'const token = "pk_live_839a9c812bf9";', subtitle: 'Copied from VS Code · 14 mins ago', category: 'clipboard', shortcut: '⌘ C', iconType: 'code', meta: 'Code Snippet' },
  { id: 'clip-3', title: 'Color: #484950 (Frosted Slate)', subtitle: 'Copied from Figma · 1 hour ago', category: 'clipboard', shortcut: '⌘ C', iconType: 'palette', meta: 'Hex Color' },
  { id: 'clip-4', title: 'Meeting link: https://meet.google.com/xyz', subtitle: 'Copied from Slack · 3 hours ago', category: 'clipboard', shortcut: '⌘ C', iconType: 'calendar', meta: 'Meeting URL' },
];

export const AI_PROMPTS: CommandItem[] = [
  { id: 'ai-1', title: 'Summarize current clipboard', subtitle: 'Extract key points, action items and summary', category: 'ai', shortcut: '⌥ S', iconType: 'sparkles', meta: 'AI Assistant' },
  { id: 'ai-2', title: 'Explain code snippet in detail', subtitle: 'Analyze complexity, types, and suggest optimizations', category: 'ai', shortcut: '⌥ E', iconType: 'code', meta: 'AI Code Review' },
  { id: 'ai-3', title: 'Generate TypeScript types from JSON', subtitle: 'Infer strict interface definitions with JSDoc', category: 'ai', shortcut: '⌥ T', iconType: 'code', meta: 'AI Generator' },
  { id: 'ai-4', title: 'Draft professional Slack reply', subtitle: 'Clear, polite and concise messaging tone', category: 'ai', shortcut: '⌥ D', iconType: 'chat', meta: 'AI Writing' },
];

export const ALL_ITEMS: CommandItem[] = [
  ...APPLICATIONS,
  ...FILES,
  ...ACTIONS,
  ...CLIPBOARD,
  ...AI_PROMPTS,
];
