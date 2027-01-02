import { cpSync } from "fs";
import path from "path";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const host = process.env.TAURI_DEV_HOST;

/** pdf.js loads fonts, character maps and image decoders as it needs them, so they sit next to the app */
function pdfjsAssets(): Plugin {
    return {
        name: "pdfjs-assets",
        buildStart() {
            for (const dir of ["cmaps", "standard_fonts", "wasm", "iccs"]) {
                cpSync(path.resolve(__dirname, "node_modules/pdfjs-dist", dir), path.resolve(__dirname, "public/pdfjs", dir), {
                    recursive: true,
                    // The engine for scripts inside PDFs, which this app never runs
                    filter: (from) => !path.basename(from).startsWith("quickjs-eval"),
                });
            }
        },
    };
}

export default defineConfig({
    plugins: [react(), tailwindcss(), pdfjsAssets()],
    resolve: {
        alias: { "@": path.resolve(__dirname, "./src") },
    },
    // Keep Rust errors visible, and use the fixed port Tauri expects
    clearScreen: false,
    server: {
        port: 1430,
        strictPort: true,
        host: host || false,
        hmr: host ? { protocol: "ws", host, port: 1431 } : undefined,
        watch: { ignored: ["**/src-tauri/**"] },
    },
});
