import { defineConfig } from 'wxt';

/** The config worker that hands out the built-in library's public key (from WXT_CONFIG_URL in .env.production). */
function configHost(): string[] {
  try { const u = new URL(process.env.WXT_CONFIG_URL ?? ''); return u.protocol === 'https:' ? [`${u.origin}/*`] : []; } catch { return []; }
}

/** The web app this build belongs to (from WXT_WEB_APP_URL in .env.production). */
function webApp(): string[] {
  try { const u = new URL(process.env.WXT_WEB_APP_URL ?? ''); return u.protocol === 'https:' ? [`${u.origin}/*`] : []; } catch { return []; }
}

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  // A function, so it runs after WXT has read the .env files for this build
  manifest: () => ({
    name: 'Video Library',
    description: 'Save competitor videos from YouTube, TikTok and Instagram into a library you share with friends.',
    // Fixed extension ID (aimilfijkimeccbcamhalplfhclaeehb) for everyone who loads it, so one Google sign-in redirect works for all
    key: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAxuu7UgHi+oslHTQBFrn5KxnfvvwU1xgYJETVcShDRmirQ9wFqpJKB3ukn1Rv/YyEN/fcUVAL3H4iR2MgmGjOkMno8D/eqqEP1jD/5aUETl9KaQW5Xp8tcJw7AiS+1vCyyYmXNKiRAVd8uIYwBmpEu0HPsnyx7cIr2yOx41RXZm48wh0Jmz/ezxq59mMBENcXVILCTiBYqvIAKb9i1FONSuclTHpm4MdHYv7x7r6zk1Eypz8n8XCpzoA0GrewscnbSA4+V4gJx5g9XxzCp0PezujLYDCWyfyHc+5Z8mxU+WuzQH0loHomvVOVoaOP//frE7DRoQyKoybU5GcYAgoXbQIDAQAB',
    // scripting: puts the page script back into tabs that were open when the extension was reloaded or updated
    // downloads: saves videos into a folder per creator, without asking for every file
    permissions: ['storage', 'contextMenus', 'alarms', 'activeTab', 'notifications', 'identity', 'scripting', 'downloads'],
    // The web app's Download and Refresh buttons talk to the extension (checked again in background.ts)
    externally_connectable: { matches: webApp() },
    host_permissions: [
      'https://www.youtube.com/*',
      'https://m.youtube.com/*',
      'https://www.tiktok.com/*',
      'https://www.instagram.com/*',
      // Where Google sign-in comes back to, read in a tab by phone browsers without chrome.identity
      'https://aimilfijkimeccbcamhalplfhclaeehb.chromiumapp.org/*',
      'https://*.supabase.co/*',
      'https://generativelanguage.googleapis.com/*',
      ...configHost(),
    ],
    // Only asked for when you turn on Ollama in Settings
    optional_host_permissions: ['http://localhost/*', 'http://127.0.0.1/*'],
    // Chrome allows four suggested shortcuts; each can be changed at chrome://extensions/shortcuts
    commands: {
      _execute_action: { suggested_key: { default: 'Alt+Shift+V' }, description: 'Open Video Library' },
      'quick-save': { suggested_key: { default: 'Alt+Shift+S' }, description: 'Save the video on this page' },
      'open-library': { suggested_key: { default: 'Alt+Shift+L' }, description: 'Open your library' },
      'track-account': { suggested_key: { default: 'Alt+Shift+T' }, description: 'Track the creator whose profile is open' },
    },
  }),
});
