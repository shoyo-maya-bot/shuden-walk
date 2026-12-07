// 帰り道を決めてから、歩いて、周辺を探すまでの流れ。
// 画面の操作は AI の手順（agent.act）で書き、結果は決まった方法（expect）で確かめる（AI の判定に任せない）。
import { test } from "@e2e-dev/web";
import { expect } from "e2e";

const DEMO = "/?demo=1&tiles=off";

// 1 つのファイルのテストは順番に動く（e2e の既定）ので、ファイル直下の変数で足りる。fullyParallel にするなら fixture に移す
let outside: string[] = [];

test.beforeEach(async ({ browser }) => {
  // localhost 以外への通信は止めて記録する（デモでは外部に送らない、を確かめる）
  outside = [];
  await browser.route("**/*", async (route) => {
    const url = new URL(route.request.url);
    if (url.hostname === "localhost" || url.hostname === "127.0.0.1") return route.continue();
    outside.push(url.origin);
    return route.abort();
  });
});

test.afterEach(async () => {
  expect(outside).toEqual([]);
});

test("例の帰り道を選ぶと、距離・時間・カロリーの見込みが出る", async ({ app, agent, screen, browser }) => {
  await app.open(DEMO);
  await expect(screen.getByText("出発地と目的地を置くと、距離・時間・カロリーの見込みが出ます。")).toBeVisible();
  await agent.act("「例の帰り道」から、千代田区から杉並区へ帰る道を選ぶ");
  // 名前が出るだけでなく、出発地・目的地のどちらに出るかまで確かめる（逆になっても気づけるように）
  await expect(browser.locator("#from-text")).toHaveText("千代田区のあたり");
  await expect(browser.locator("#to-text")).toHaveText("杉並区のあたり");
  await expect(browser.locator("#stat-dist")).toHaveText(/km/);
  await expect(browser.locator("#stat-kcal")).toHaveText(/kcal/);
});

test("つまみで歩き進めると、歩いた距離が増える", async ({ app, agent, browser }) => {
  await app.open(`${DEMO}&preset=chiyoda-suginami`);
  await expect(browser.locator("#walked-out")).toHaveText(/^0 m（/);
  await agent.act("「歩いてみる」のつまみを、真ん中あたりまで動かす");
  await expect(browser.locator("#walked-out")).toHaveText(/^[1-9]\d*(\.\d)? km（/);
});

test("周辺を探すと、デモでは架空のサンプルが出る", async ({ app, agent, screen }) => {
  await app.open(`${DEMO}&preset=chiyoda-suginami`);
  await agent.act("「周辺を探す」で、いまの場所の周りを探す");
  // 件数の見出し（li.poi-head）や 0 件のときの文言では通らないよう、架空のサンプルの名前で確かめる
  await expect(screen.getByText("（サンプル）架空の公衆トイレ A")).toBeVisible();
});
