import { defineConfig } from "electron-vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

export default defineConfig({
  main: {
    build: {
      outDir: "dist/main",
      sourcemap: false
    }
  },
  preload: {
    build: {
      outDir: "dist/preload",
      sourcemap: false
    }
  },
  renderer: {
    build: {
      sourcemap: false
    },
    resolve: {
      alias: {
        "@renderer": resolve(__dirname, "src/renderer/src")
      }
    },
    plugins: [react()]
  }
});
