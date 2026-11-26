import { describe, expect, it } from "vitest";
import {
  bboxAround,
  haversine,
  inBBox,
  isLonLat,
  type LonLat,
  lineLength,
  pointAlong,
  projectOnLine,
} from "../src/lib/geo.ts";

describe("haversine", () => {
  it("緯度 1 度はおよそ 111.2 km", () => {
    expect(haversine([139.7, 35], [139.7, 36])).toBeCloseTo(111_195, -1);
  });
  it("同じ点は 0 m、向きを入れ替えても同じ", () => {
    const a: LonLat = [139.76, 35.68];
    const b: LonLat = [139.7, 35.69];
    expect(haversine(a, a)).toBe(0);
    expect(haversine(a, b)).toBeCloseTo(haversine(b, a), 6);
  });
  it("東京の緯度では経度 0.01 度がおよそ 905 m", () => {
    expect(haversine([139.7, 35.68], [139.71, 35.68])).toBeGreaterThan(895);
    expect(haversine([139.7, 35.68], [139.71, 35.68])).toBeLessThan(915);
  });
});

describe("lineLength / pointAlong", () => {
  const line: LonLat[] = [
    [139.7, 35.68],
    [139.7, 35.69],
    [139.71, 35.69],
  ];
  it("区間の長さの合計", () => {
    expect(lineLength(line)).toBeCloseTo(haversine(line[0], line[1]) + haversine(line[1], line[2]), 6);
    expect(lineLength([])).toBe(0);
  });
  it("途中の点・はみ出した距離", () => {
    const first = haversine(line[0], line[1]);
    expect(pointAlong(line, first / 2)[1]).toBeCloseTo(35.685, 6);
    expect(pointAlong(line, -5)).toEqual(line[0]);
    expect(pointAlong(line, 1e9)).toEqual(line[2]);
  });
});

describe("projectOnLine", () => {
  const line: LonLat[] = [
    [139.7, 35.68],
    [139.72, 35.68],
  ];
  it("区間の真ん中の横にある点", () => {
    const p = projectOnLine([139.71, 35.681], line);
    expect(p.offset).toBeCloseTo(111.2, 0);
    expect(p.along).toBeCloseTo(lineLength(line) / 2, -1);
  });
  it("始点より手前の点は始点に寄せる", () => {
    const p = projectOnLine([139.69, 35.68], line);
    expect(p.along).toBe(0);
    expect(p.offset).toBeCloseTo(haversine([139.69, 35.68], line[0]), 3);
  });
  it("折れ線では一番近い区間を選ぶ", () => {
    const bent: LonLat[] = [
      [139.7, 35.68],
      [139.71, 35.68],
      [139.71, 35.69],
    ];
    const p = projectOnLine([139.7105, 35.685], bent);
    expect(p.point[0]).toBeCloseTo(139.71, 6);
    expect(p.along).toBeGreaterThan(haversine(bent[0], bent[1]));
  });
  it("点が 1 つ・0 個の経路", () => {
    expect(projectOnLine([139.7, 35.69], [[139.7, 35.68]]).along).toBe(0);
    expect(() => projectOnLine([139.7, 35.69], [])).toThrow();
  });
});

describe("bbox / isLonLat", () => {
  it("margin m だけ広げた矩形", () => {
    const b = bboxAround(
      [
        [139.7, 35.68],
        [139.71, 35.69],
      ],
      1000,
    );
    expect(inBBox([139.705, 35.685], b)).toBe(true);
    expect(inBBox([139.7, 35.694], b)).toBe(true);
    expect(inBBox([139.7, 35.71], b)).toBe(false);
  });
  it("座標として使えない値を弾く", () => {
    expect(isLonLat([139.7, 35.6])).toBe(true);
    expect(isLonLat(["139.7", 35.6])).toBe(false);
    expect(isLonLat([200, 35])).toBe(false);
    expect(isLonLat([Number.NaN, 35])).toBe(false);
    expect(isLonLat(null)).toBe(false);
  });
});
