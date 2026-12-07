// 帰り道を決めてから、歩いて、周辺を探すまでの流れ。
// 画面の操作は AI の手順（agent.act）で書き、結果は決まった方法（expect）で確かめる（AI の判定に任せない）。
import { test } from "@e2e-dev/web";
import { expect } from "e2e";

const DEMO = "/?demo=1&tiles=off";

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
  await expect(screen.getByText("千代田区のあたり")).toBeVisible();
  await expect(screen.getByText("杉並区のあたり")).toBeVisible();
  await expect(browser.locator("#stat-dist")).toHaveText(/km/);
  await expect(browser.locator("#stat-kcal")).toHaveText(/kcal/);
});

test("つまみで歩き進めると、歩いた距離が増える", async ({ app, agent, browser }) => {
  await app.open(`${DEMO}&preset=chiyoda-suginami`);
  await expect(browser.locator("#walked-out")).toHaveText(/^0/);
  await agent.act("「歩いてみる」のつまみを、真ん中あたりまで動かす");
  await expect(browser.locator("#walked-out")).not.toHaveText(/^0/);
});

test("周辺を探すと、デモでは架空のサンプルが出る", async ({ app, agent, browser }) => {
  await app.open(`${DEMO}&preset=chiyoda-suginami`);
  await agent.act("「周辺を探す」で、いまの場所の周りを探す");
  await expect(browser.locator("#poi-list li").first()).toBeVisible();
  await expect(browser.locator("#poi-status")).toHaveText(/サンプル/);
});
