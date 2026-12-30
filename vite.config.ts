import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

// Caminhos relativos: a página funciona em qualquer pasta, como em usuario.github.io/projeto/.
export default defineConfig({
  base: './',
  define: { __VERSION__: JSON.stringify(version) },
  build: { chunkSizeWarningLimit: 900 },
  server: { host: true },
});
