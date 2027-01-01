import { defineConfig } from "vite";
export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules"))
            return /\/(react|react-dom|scheduler)\//.test(id)
              ? "react"
              : "charts";
        },
      },
    },
  },
});
