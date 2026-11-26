import { defineConfig, loadEnv, type Plugin } from "vite";

const origin = (url: string) => {
  try {
    return new URL(url.replace(/\{[a-z]\}/g, "a")).origin;
  } catch {
    return "";
  }
};

/**
 * ビルドした index.html に CSP を入れる。読み込める先は、地図タイル・Overpass・ルーティングの設定から作る。
 * 開発サーバーでは Vite が style を差し込むので入れない。
 */
function csp(env: Record<string, string>): Plugin {
  const tiles = [
    env.VITE_TILE_URL || "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    "https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png",
  ];
  const connect = [
    env.VITE_OVERPASS_URL || "https://overpass-api.de/api/interpreter",
    env.VITE_ROUTER_URL || "https://routing.openstreetmap.de/routed-foot/route/v1/driving",
  ];
  const list = (urls: string[]) => [...new Set(urls.map(origin).filter(Boolean))].join(" ");
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    `img-src 'self' data: ${list(tiles)}`,
    `connect-src 'self' ${list(connect)}`,
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join("; ");
  return {
    name: "shuden-walk-csp",
    apply: "build",
    transformIndexHtml(html) {
      return html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`,
      );
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  return {
    // GitHub Pages のプロジェクトページ（/<repo>/）でも、ほかの場所でも動くように相対パスにする
    base: "./",
    build: { target: "es2022", outDir: "dist", assetsInlineLimit: 0 },
    plugins: [csp(env)],
  };
});
