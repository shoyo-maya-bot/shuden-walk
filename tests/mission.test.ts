import { describe, expect, it } from "vitest";
import { clamp, distanceBand, estimate, PACES, progress } from "../src/lib/mission.ts";

describe("estimate", () => {
  it("時速 4 km で 10 km は 2 時間 30 分、休憩 2 回で 2 時間 50 分", () => {
    const e = estimate(10_000, PACES.normal, 60);
    expect(e.walkMinutes).toBeCloseTo(150, 6);
    expect(e.totalMinutes).toBeCloseTo(170, 6);
  });
  it("カロリー = メッツ × 体重 × 時間", () => {
    expect(estimate(10_000, PACES.normal, 60).kcal).toBeCloseTo(3.0 * 60 * 2.5, 6);
    expect(estimate(4_800, PACES.brisk, 50).kcal).toBeCloseTo(3.5 * 50 * 1, 6);
  });
  it("1 時間ちょうどなら休憩なし。負の距離や変な体重でも落ちない", () => {
    expect(estimate(4_000, PACES.normal, 60).totalMinutes).toBeCloseTo(60, 6);
    expect(estimate(-5, PACES.normal, 60).kcal).toBe(0);
    expect(estimate(4_000, PACES.normal, Number.NaN).kcal).toBeCloseTo(3.0 * 20, 6);
  });
});

describe("distanceBand（中央防災会議の想定に当てはめた目安）", () => {
  it.each([
    [3_000, "near", 0],
    [10_000, "ok", 0],
    [12_000, "hard", 20],
    [15_500, "hard", 55],
    [20_000, "stay", 100],
    [35_000, "stay", 100],
  ])("%i m → %s（帰宅困難 %i%）", (m, id, pct) => {
    const b = distanceBand(m);
    expect(b.id).toBe(id);
    expect(b.difficultPercent).toBe(pct);
    expect(b.message.length).toBeGreaterThan(0);
  });
});

describe("文言", () => {
  it("帰宅可能・帰宅困難の目安には「むやみに移動を開始しない」を添える", () => {
    for (const m of [8_000, 15_000, 25_000]) expect(distanceBand(m).message).toContain("むやみに移動を開始");
  });
});

describe("progress", () => {
  it("歩いた距離を経路の長さに収める", () => {
    expect(progress(8_000, 2_000, PACES.normal, 60)).toMatchObject({ walkedM: 2_000, remainingM: 6_000, ratio: 0.25 });
    expect(progress(8_000, 99_999, PACES.normal, 60).remainingM).toBe(0);
    expect(progress(0, 10, PACES.normal, 60).ratio).toBe(0);
  });
  it("clamp", () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(Number.NaN, 1, 3)).toBe(1);
  });
});
