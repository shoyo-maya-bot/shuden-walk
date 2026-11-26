import { describe, expect, it } from "vitest";
import { buildRouteUrl, parseRoute, RateGate } from "../src/lib/router.ts";

describe("buildRouteUrl", () => {
  it("経度,緯度;経度,緯度 の順で、GeoJSON の形を頼む", () => {
    const url = buildRouteUrl("https://example.com/route/v1/foot/", [139.7536, 35.694], [139.6364, 35.6995]);
    expect(url).toBe(
      "https://example.com/route/v1/foot/139.75360,35.69400;139.63640,35.69950?overview=full&geometries=geojson&steps=false&alternatives=false",
    );
  });
});

describe("parseRoute", () => {
  const ok = {
    code: "Ok",
    routes: [
      {
        distance: 1234.5,
        duration: 900,
        geometry: {
          type: "LineString",
          coordinates: [
            [139.7, 35.68],
            [139.71, 35.68],
          ],
        },
      },
    ],
  };
  it("正しい応答", () => {
    expect(parseRoute(ok)).toEqual({
      line: [
        [139.7, 35.68],
        [139.71, 35.68],
      ],
      distanceM: 1234.5,
      durationS: 900,
    });
  });
  it("エラー・点が足りない・座標がおかしい・距離がないものは null", () => {
    expect(parseRoute({ code: "NoRoute", routes: [] })).toBeNull();
    expect(
      parseRoute({ ...ok, routes: [{ ...ok.routes[0], geometry: { coordinates: [[139.7, 35.68]] } }] }),
    ).toBeNull();
    expect(
      parseRoute({
        ...ok,
        routes: [
          {
            ...ok.routes[0],
            geometry: {
              coordinates: [
                [139.7, 35.68],
                ["x", 1],
              ],
            },
          },
        ],
      }),
    ).toBeNull();
    expect(parseRoute({ ...ok, routes: [{ ...ok.routes[0], distance: "1" }] })).toBeNull();
    expect(parseRoute(null)).toBeNull();
  });
});

describe("buildRouteUrl の丸め", () => {
  it("外部に送る座標は小数 5 桁（約 1 m）に丸める", () => {
    expect(buildRouteUrl("https://example.com/r", [139.1234567, 35.7654321], [139, 35])).toContain(
      "/139.12346,35.76543;139.00000,35.00000?",
    );
  });
});

describe("RateGate", () => {
  it("保存先を渡すと、開き直したページ（別のインスタンス）でも間隔が効く", () => {
    let saved: string | null = null;
    const store = {
      get: () => saved,
      set: (v: string) => {
        saved = v;
      },
    };
    let t = 100_000;
    expect(new RateGate(30_000, () => t, store).take()).toBe(0);
    t += 1_000;
    expect(new RateGate(30_000, () => t, store).take()).toBe(29_000);
    t += 29_000;
    expect(new RateGate(30_000, () => t, store).take()).toBe(0);
  });
  it("未来の時刻や壊れた値が保存されていても固まらない", () => {
    let saved: string | null = "9999999999999";
    const store = {
      get: () => saved,
      set: (v: string) => {
        saved = v;
      },
    };
    const gate = new RateGate(30_000, () => 1_000_000, store);
    expect(gate.take()).toBe(30_000);
    saved = "abc";
    expect(gate.take()).toBe(0);
  });
  it("間隔が空くまで待ち時間を返す", () => {
    let t = 1_000;
    const gate = new RateGate(30_000, () => t);
    expect(gate.take()).toBe(0);
    t += 10_000;
    expect(gate.take()).toBe(20_000);
    t += 20_000;
    expect(gate.take()).toBe(0);
  });
});
