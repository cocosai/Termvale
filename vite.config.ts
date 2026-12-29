import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

const host = process.env.TAURI_DEV_HOST;
const flattenCascadeLayers = {
  postcssPlugin: "termvale-flatten-cascade-layers",
  Once(root: import("postcss").Root) {
    root.walkAtRules("layer", (layer) => {
      layer.replaceWith(...(layer.nodes ?? []));
    });
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  css: {
    postcss: {
      plugins: [flattenCascadeLayers],
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  clearScreen: false,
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
      ignored: ["**/src-tauri/**", "**/crates/**", "**/target/**", "**/output/**", "**/.playwright-cli/**"],
    },
  },
  build: {
    target: ["es2022", "chrome110", "safari15"],
    minify: "esbuild",
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          xterm: [
            "@xterm/xterm",
            "@xterm/addon-fit",
            "@xterm/addon-search",
            "@xterm/addon-web-links",
            "@xterm/addon-webgl",
          ],
          vendor: ["react", "react-dom", "zustand", "lucide-react"],
        },
      },
    },
  },
});
