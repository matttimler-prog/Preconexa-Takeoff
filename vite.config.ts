import { defineConfig } from "vite";
import type { Plugin } from "vite";
import react from "@vitejs/plugin-react";

/** Writes precache.json: every built file, so the offline copy can save the whole app (PDF reader included) on first visit. */
const precacheList = (): Plugin => ({
  name: "precache-list",
  apply: "build",
  generateBundle(_opts, bundle) {
    const files = ["/", "/manifest.webmanifest", "/icon.svg", ...Object.keys(bundle).map((f) => "/" + f)];
    this.emitFile({ type: "asset", fileName: "precache.json", source: JSON.stringify({ files }) });
  },
});

export default defineConfig({ plugins: [react(), precacheList()] });
