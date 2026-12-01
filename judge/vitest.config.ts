import { defineConfig } from 'vitest/config';

// The judge's own tests only: the frozen copy's tests are the desks' record, not run here.
export default defineConfig({ test: { include: ['src/**/*.test.ts'] } });
