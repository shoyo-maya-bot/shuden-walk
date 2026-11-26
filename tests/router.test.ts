import { describe, expect, it } from "vitest";
import { buildRouteUrl, parseRoute, RateGate } from "../src/lib/router.ts";

describe("buildRouteUrl", () => {
  it("経度,緯度;経度,緯度 の順で、GeoJSON の形を頼む", () => {
    const url = buildRouteUrl("https://example.com/route/v1/foot/", [139.7536, 35.694], [139.6364, 35.6995]);
    expect(url).toBe(
      "https://example.com/route/v1/foot/139.753600,35.694000;139.636400,35.699500?overview=full&geometries=geojson&steps=false&alternatives=false",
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

describe("RateGate", () => {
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
