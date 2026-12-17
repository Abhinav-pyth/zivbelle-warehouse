import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { loadBaseEnv, resolveTestDatabaseUrl } from './tests/test-env';

const baseEnv = loadBaseEnv();

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 30000,
    globalSetup: ['./tests/global-setup.ts'],
    env: {
      ...baseEnv,
      NODE_ENV: 'test',
      DATABASE_URL: resolveTestDatabaseUrl(),
      APP_URL: 'http://127.0.0.1:3000',
      SESSION_TTL_DAYS: baseEnv.SESSION_TTL_DAYS ?? '7',
    },
  },
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') },
  },
});
