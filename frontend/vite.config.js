import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  server: { port: 5173, proxy: { '/api': { target: 'http://127.0.0.1:5080', timeout: 900000, proxyTimeout: 900000 } } },
  build: {
    rollupOptions: {
      input: ['index.html', 'guide/en/index.html', 'guide/zh-TW/index.html'].map(
        path => fileURLToPath(new URL(path, import.meta.url))
      )
    }
  }
});
