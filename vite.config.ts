import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const host = process.env.TAURI_DEV_HOST;

export default defineConfig(async ({ mode }) => {
  const isShareViewer = mode === "share";

  return {
    plugins: [react(), tailwindcss()],
    base: isShareViewer ? "./" : "/",
    clearScreen: false,
    build: isShareViewer
      ? {
          outDir: "dist-share",
          emptyOutDir: true,
          rollupOptions: {
            input: {
              share: "share.html",
            },
          },
        }
      : undefined,
    server: {
      port: 1420,
      strictPort: true,
      host: host || false,
      hmr: host
        ? {
            protocol: "ws",
            host,
            port: 1421,
          }
        : undefined,
      watch: {
        ignored: ["**/src-tauri/**"],
      },
    },
  };
});
