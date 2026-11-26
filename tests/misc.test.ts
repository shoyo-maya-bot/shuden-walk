import { describe, expect, it } from "vitest";
import { escapeHtml, formatDistance, formatDuration, formatKcal, riceballs } from "../src/lib/format.ts";
import { haversine } from "../src/lib/geo.ts";
import { formatHash, parseHash } from "../src/lib/hash.ts";
import { PRESETS } from "../src/lib/presets.ts";
import { TIPS, tipFor } from "../src/lib/tips.ts";

describe("format", () => {
  it("距離・時間・カロリー", () => {
    expect(formatDistance(234)).toBe("230 m");
    expect(formatDistance(1234)).toBe("1.2 km");
    expect(formatDistance(12_345)).toBe("12 km");
    expect(formatDuration(45)).toBe("45 分");
    expect(formatDuration(120)).toBe("2 時間");
    expect(formatDuration(170)).toBe("2 時間 50 分");
    expect(formatKcal(456)).toBe("460 kcal");
    expect(formatDistance(Number.NaN)).toBe("—");
    expect(riceballs(450)).toBe(2.5);
  });
  it("HTML のエスケープ", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  });
});

describe("hash", () => {
  it("出発地と目的地を往復できる", () => {
    const h = formatHash({ from: [139.7536, 35.694], to: [139.6364, 35.6995] });
    expect(h).toBe("#from=139.75360,35.69400&to=139.63640,35.69950");
    expect(parseHash(h)).toEqual({ from: [139.7536, 35.694], to: [139.6364, 35.6995] });
  });
  it("おかしな値は無視", () => {
    expect(parseHash("#from=abc&to=139,999")).toEqual({ from: undefined, to: undefined });
    expect(formatHash({})).toBe("");
  });
});

describe("presets", () => {
  it("ラベルの「約 N km」が直線距離と 1.5 km 以上ずれていない", () => {
    for (const p of PRESETS) {
      const km = Number(/約 (\d+) km/.exec(p.label)?.[1]);
      expect(Math.abs(haversine(p.from.point, p.to.point) / 1000 - km), p.id).toBeLessThan(1.5);
    }
  });
});

describe("tips", () => {
  it("すべてに出典（https）がある・id が重ならない", () => {
    expect(new Set(TIPS.map((t) => t.id)).size).toBe(TIPS.length);
    for (const t of TIPS) {
      expect(t.source.url).toMatch(/^https:\/\//);
      expect(t.source.label.length).toBeGreaterThan(0);
    }
  });
  it("指定避難所の説明は国土地理院のページの言い方に合わせる", () => {
    const t = TIPS.find((x) => x.id === "kinkyu-vs-hinanjo");
    expect(t?.body).toContain("災害の危険から命を守るために緊急的に避難する場所");
    expect(t?.body).toContain("災害の危険がなくなるまでの一時的な避難施設");
    expect(t?.body).toContain("指定避難所ではなく");
  });
  it("チェックポイントの番号で順に回る", () => {
    expect(tipFor(0)).toBe(TIPS[0]);
    expect(tipFor(TIPS.length)).toBe(TIPS[0]);
    expect(tipFor(-1)).toBe(TIPS[TIPS.length - 1]);
  });
});
