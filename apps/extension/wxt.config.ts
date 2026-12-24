import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'Video Library',
    description: 'Save competitor videos from YouTube, TikTok and Instagram into a library you share with friends.',
    permissions: ['storage', 'contextMenus', 'alarms', 'activeTab', 'notifications'],
    host_permissions: [
      'https://www.youtube.com/*',
      'https://m.youtube.com/*',
      'https://www.tiktok.com/*',
      'https://www.instagram.com/*',
      'https://*.supabase.co/*',
      'https://generativelanguage.googleapis.com/*',
    ],
    // Only asked for when you turn on Ollama in Settings
    optional_host_permissions: ['http://localhost/*', 'http://127.0.0.1/*'],
    commands: {
      'quick-save': {
        suggested_key: { default: 'Alt+Shift+S' },
        description: 'Save the video on this page',
      },
    },
  },
});
