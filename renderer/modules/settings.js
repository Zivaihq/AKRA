// renderer/modules/settings.js
// Minimal settings skeleton for Phase 0: tab definitions and a registry.
// Each feature phase registers its own tab content here without rewriting
// renderer/index.html.

const tabs = [
  { id: 'general', label: 'General' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'sounds', label: 'Sounds' },
  { id: 'shortcuts', label: 'Shortcuts' },
  { id: 'agent', label: 'Agent' },
  { id: 'account', label: 'Account' },
  { id: 'plan', label: 'Plan' },
  { id: 'data', label: 'Data' },
  { id: 'security', label: 'Security' }
];

let activeTab = 'general';
let tabContent = new Map();

function registerTabContent(id, html) {
  tabContent.set(id, html);
}

function getTabs() {
  return tabs;
}

function getActiveTab() {
  return activeTab;
}

function setActiveTab(id) {
  if (tabs.some(t => t.id === id)) activeTab = id;
}

export { tabs, activeTab, registerTabContent, getTabs, getActiveTab, setActiveTab };
