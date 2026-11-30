import { readFileSync } from 'node:fs';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

const rootPackage = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf-8'),
) as { version: string };

export default defineConfig({
  // GitHub Pages serves a project site from /<repository>/; CI sets BASE_PATH (Phase 0, step 5).
  base: process.env['BASE_PATH'] ?? '/',
  plugins: [svelte()],
  define: {
    __APP_VERSION__: JSON.stringify(rootPackage.version),
  },
});
