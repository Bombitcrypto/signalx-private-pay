import { defineConfig } from 'vite';

// Per @anomaorg/anoma-app-sdk README: @anomaorg/arm-bindings locates its WASM
// binary relative to import.meta.url, so Vite dev pre-bundling must exclude it.
// Production builds resolve the asset natively.
export default defineConfig({
  server: { port: 5173 },
  preview: { port: 4173 },
  optimizeDeps: { exclude: ['@anomaorg/arm-bindings'] },
});
