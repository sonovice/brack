import { defineConfig } from "vite";
import solid from "vite-plugin-solid";
import basicSsl from "@vitejs/plugin-basic-ssl";

export default defineConfig({
  plugins: [solid(), basicSsl()],
  server: { port: 4173 },
  preview: { port: 4173 },
  build: { target: "esnext" },
  test: { environment: "jsdom", setupFiles: ["./src/test/setup.ts"] },
  worker: { format: "es" },
});
