import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { devVaultPlugin } from './tools/devVaultPlugin.ts';

// base 用相对路径：站点既能放在 https://<user>.github.io/<repo>/ 也能放在自定义域名根目录。
export default defineConfig(({ mode }) => ({
  base: './',
  // 演示模式（npm run dev:demo）读写 .demo/ 下的演示库，不碰真实的 vault/。
  plugins: [react(), devVaultPlugin({ dataRoot: mode === 'demo' ? '.demo' : undefined })],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'scripts/**/*.test.ts', 'tools/**/*.test.ts'],
  },
}));
