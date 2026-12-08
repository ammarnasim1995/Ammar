import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3100,
    // The AI server holds the Anthropic credentials; the browser only talks to /api.
    proxy: { '/api': 'http://localhost:8787' },
  },
  test: { globals: true, environment: 'node', include: ['tests/**/*.test.ts'] },
});
