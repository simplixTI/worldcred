import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    setupFiles: ["tests/setup.ts"],
    // limpa as fixtures no fim; sem isso a carteira do admin enche de "Teste E2E"
    globalSetup: ["tests/global-setup.ts"],
    // os E2E compartilham um Supabase só: em paralelo um arquivo atropela o outro
    fileParallelism: false,
    // os testes de ponta a ponta falam com o Supabase remoto; 5s é pouco e dá falha intermitente
    testTimeout: 30000,
    hookTimeout: 30000,
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "src"), "server-only": path.resolve(__dirname, "tests/stubs/server-only.ts") },
  },
});
