// ビルド済みのサイト（dist/）を手元で配信し、README 用のスクリーンショットを docs/ に撮る。
// 使い方: npm run build && CHROME_PATH=/path/to/chrome npm run screenshot
//   ?demo=1 で開くので、Overpass やルーティングには問い合わせない（周辺は同梱の架空サンプル）。
//   地図タイルは数十枚だけ読む。SCREENSHOT_TILES=off にするとタイルなしで撮る（通信できない環境向け）。
//   通信にプロキシが要る環境では HTTPS_PROXY をそのまま Chrome に渡す。
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { preview } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
const docs = join(root, "docs");
const tiles = process.env.SCREENSHOT_TILES === "off" ? "&tiles=off" : "";
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;

const server = await preview({ root, preview: { port: 4173, strictPort: true, open: false }, logLevel: "warn" });
const base = server.resolvedUrls?.local[0] ?? "http://localhost:4173/";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  headless: true,
  proxy: proxy ? { server: proxy, bypass: "localhost,127.0.0.1" } : undefined,
});

async function shoot({ name, viewport, walked, search }) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: viewport.width < 500 ? 2 : 1,
    locale: "ja-JP",
    timezoneId: "Asia/Tokyo",
    colorScheme: "dark",
    isMobile: viewport.width < 500,
    hasTouch: viewport.width < 500,
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    // タイルの読み込み失敗（通信できない環境）は気にしない。CSP 違反などは拾う
    if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text());
  });
  await page.goto(`${base}?demo=1&preset=chiyoda-suginami&walked=${walked}${tiles}`);
  await page.locator("body[data-ready='1']").waitFor({ timeout: 15_000 });
  if (search) {
    await page.getByRole("button", { name: "周辺を探す" }).click();
    await page.locator("#poi-list li").nth(1).waitFor({ timeout: 10_000 });
  }
  // パネルは「帰宅ミッション」が見える位置にする
  await page.evaluate((mobile) => {
    const panel = document.querySelector(".panel");
    if (panel) panel.scrollTop = 0;
    const mission = document.querySelector(".mission");
    if (mobile && mission)
      window.scrollTo(0, mission.getBoundingClientRect().top + window.scrollY - window.innerHeight * 0.46 - 8);
    else window.scrollTo(0, 0);
  }, viewport.width < 500);
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(1200);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (overflow > 0) throw new Error(`${name}: 横にはみ出しています（${overflow}px）`);
  await page.screenshot({ path: join(docs, `${name}.png`) });
  if (errors.length > 0) throw new Error(`${name}: ページでエラーが出ました:\n${errors.join("\n")}`);
  await context.close();
}

try {
  await shoot({ name: "desktop", viewport: { width: 1440, height: 900 }, walked: 6200, search: true });
  await shoot({ name: "mobile", viewport: { width: 390, height: 844 }, walked: 3600, search: false });
  console.log(`screenshots written to ${docs}`);
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
