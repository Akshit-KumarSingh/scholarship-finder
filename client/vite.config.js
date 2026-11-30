import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The browser talks to localhost:5173 only; Vite forwards /api to Express.
// Same site → the login cookie is sent automatically, no CORS needed.
const proxy = { "/api": process.env.API_TARGET || "http://localhost:3000" };

export default defineConfig({
  plugins: [react()],
  // strictPort: if 5173 is busy (an old Vite still running), stop with an
  // error instead of quietly moving to 5174, which breaks the login cookie setup.
  server: { port: 5173, strictPort: true, proxy },
  preview: { port: 4173, proxy },
});
