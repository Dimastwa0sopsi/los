import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ── версия игры ─────────────────────────────────────────────────────────────
// Номер берётся из package.json (его поднимает `npm run bump`), а номер сборки —
// из момента сборки, поэтому каждая сборка отличается даже без смены версии.
// Всё это видно в игре внизу экрана: «v0.3.0 · сборка 19.11.2026 14:03».
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "package.json"), "utf8")) as { version?: string };
const VERSION = pkg.version || "0.0.0";
const now = new Date();
const pad = (n: number) => String(n).padStart(2, "0");
const BUILD = `${pad(now.getDate())}.${pad(now.getMonth() + 1)}.${now.getFullYear()} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
const BUILD_ID = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;

// The game is distributed as one HTML file, so ship the rooftop font's
// attribution and license inside that file as well as in the source tree.
function embeddedFontLicense(): Plugin {
  return {
    name: 'embedded-roof-font-license', apply: 'build', enforce: 'post',
    generateBundle(_, bundle) {
      const page = bundle['index.html'];
      if (!page || page.type !== 'asset' || typeof page.source !== 'string') this.error('Missing single-file HTML for font license');
      const notice = fs.readFileSync(path.join(__dirname, 'docs/licenses/droid-font-README.txt'), 'utf8');
      const license = fs.readFileSync(path.join(__dirname, 'docs/licenses/droid-font-NOTICE.txt'), 'utf8');
      if ((notice + license).includes('--')) this.error('Font license cannot be embedded in an HTML comment');
      page.source += `\n<!-- Rooftop lettering: Droid Sans Bold\n${notice}\n${license}\n-->\n`;
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile(), embeddedFontLicense()],
  define: {
    __APP_VERSION__: JSON.stringify(VERSION),
    __APP_BUILD__: JSON.stringify(BUILD),
    __APP_BUILD_ID__: JSON.stringify(BUILD_ID),
  },
  // разрешаем превью-домены песочницы (*.e2b.app), локальная разработка не меняется
  server: { allowedHosts: ['.e2b.app'] },
  preview: { allowedHosts: ['.e2b.app'] },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});
