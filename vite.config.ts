import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

type NodeGlobal = typeof globalThis & {
  process?: { env?: Record<string, string | undefined> };
};

const configuredDevPort = Number.parseInt(
  (globalThis as NodeGlobal).process?.env?.RCODEX_DEV_PORT ?? "",
  10,
);
const devPort = Number.isInteger(configuredDevPort) && configuredDevPort > 0
  ? configuredDevPort
  : 5173;

/** Packaged WebView drops stylesheets requested with the crossorigin attribute. */
function packagedStylesheet() {
  return {
    name: "rcodex-packaged-stylesheet",
    apply: "build" as const,
    transformIndexHtml(html: string) {
      return html.replaceAll(
        "<link rel=\"stylesheet\" crossorigin href=",
        "<link rel=\"stylesheet\" href=",
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), packagedStylesheet()],
  // Packaged macOS WebView loads CSS from relative asset URLs, not /assets/...
  base: "./",
  clearScreen: false,
  server: {
    host: "localhost",
    port: devPort,
    strictPort: true,
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
