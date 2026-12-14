import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
        timeout: 0,
        proxyTimeout: 0,
      },
      "/ws": {
        target: "ws://127.0.0.1:8000",
        ws: true,
        changeOrigin: true,
        timeout: 0,
        proxyTimeout: 0,
        configure: (proxy) => {
          proxy.on("error", (err: NodeJS.ErrnoException) => {
            if (err.code === "ECONNRESET" || err.code === "EPIPE" || err.code === "ECONNABORTED") {
              return;
            }
          });
          proxy.on("proxyReqWs", (_proxyReq, _req, socket) => {
            socket.on("error", (err: NodeJS.ErrnoException) => {
              if (err.code === "ECONNRESET" || err.code === "EPIPE" || err.code === "ECONNABORTED") {
                return;
              }
            });
          });
        },
      },
    },
  },
});
