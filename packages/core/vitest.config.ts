import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: { environment: 'jsdom', include: ['test/**/*.test.ts', '../../supabase/functions/_shared/**/*.test.ts'] },
});
