// The keyboard shortcuts the popup and the settings page list (kept free of chrome.* so it can be tested).

export interface ShortcutRow { keys: string; what: string; where: string }

/** Chrome's command names, in the order the list shows them, with plain words for each. */
export const COMMAND_WORDS: Record<string, string> = {
  _execute_action: 'Open this popup',
  'quick-save': 'Save the video on this page at once',
  'open-library': 'Open your library in a new tab',
  'track-account': 'Track the creator whose profile is open',
};

/** Shortcuts that work inside the popup or the web app, which Chrome doesn't list. */
export const FIXED_SHORTCUTS: ShortcutRow[] = [
  { keys: '/', what: 'Search your library', where: 'Popup' },
  { keys: 'Ctrl+Enter', what: 'Save the pasted links, or close the tag panel with your changes', where: 'Popup, page panel' },
  { keys: 'Esc', what: 'Close the tag panel', where: 'Page panel' },
  { keys: '/ · j k · x · o · v · ?', what: 'Search, move, select, open, watch, all shortcuts', where: 'Web app Library' },
];

/** Chrome's commands as rows; a command with no keys set says how to set one. */
export function commandRows(commands: { name?: string; shortcut?: string; description?: string }[]): ShortcutRow[] {
  const order = Object.keys(COMMAND_WORDS);
  return commands.filter((c) => c.name && (c.name in COMMAND_WORDS || c.description))
    .sort((a, b) => (order.indexOf(a.name!) + 1 || 99) - (order.indexOf(b.name!) + 1 || 99))
    .map((c) => ({ keys: c.shortcut?.trim() || 'Not set', what: COMMAND_WORDS[c.name!] ?? c.description ?? c.name!, where: 'Any page' }));
}
