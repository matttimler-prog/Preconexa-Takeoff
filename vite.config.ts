import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// Relative base: the built folder works from any address (a website, a local folder served on this computer, or a desktop-app shell later).
export default defineConfig({ base: "./", plugins: [react()] });
