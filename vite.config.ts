import path from "path"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    port: 3000,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8791",
        changeOrigin: false,
        // 开发模式下浏览器页面的 origin 是 vite 端口（3000），
        // 而服务端的跨源白名单只认它自己的端口；代理层把 Origin 改写成 API 的 origin，
        // 否则所有写操作（发消息/已读打点/编辑…）都会被跨源检查拒成 403。
        headers: { origin: "http://127.0.0.1:8791" },
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
