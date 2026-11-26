// 地図に依存しない距離計算。座標は [経度, 緯度]（GeoJSON と同じ並び）で扱う。

export type LonLat = [lon: number, lat: number];

/** 地球の平均半径（m）。距離の目安には十分な精度 */
export const EARTH_RADIUS_M = 6_371_008.8;

const toRad = (deg: number) => (deg * Math.PI) / 180;

/** 2 点間の大円距離（m）。ハバーサインの式 */
export function haversine(a: LonLat, b: LonLat): number {
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** 折れ線の長さ（m） */
export function lineLength(line: readonly LonLat[]): number {
  let total = 0;
  for (let i = 1; i < line.length; i++) total += haversine(line[i - 1], line[i]);
  return total;
}

/** 座標として使える値か（数で、緯度経度の範囲内） */
export function isLonLat(v: unknown): v is LonLat {
  return (
    Array.isArray(v) &&
    v.length >= 2 &&
    typeof v[0] === "number" &&
    typeof v[1] === "number" &&
    Number.isFinite(v[0]) &&
    Number.isFinite(v[1]) &&
    v[0] >= -180 &&
    v[0] <= 180 &&
    v[1] >= -90 &&
    v[1] <= 90
  );
}

export interface Projection {
  /** 経路のどこに一番近いか（始点からの距離 m） */
  along: number;
  /** 経路からの距離（m） */
  offset: number;
  /** 経路上の一番近い点 */
  point: LonLat;
}

/**
 * 点を折れ線に投影する。各区間ごとに、点の近くで平面（正距円筒）に近似して最短距離を求める。
 * 数 km の区間なら誤差はごく小さい（寄り道候補の判定には十分）。
 */
export function projectOnLine(p: LonLat, line: readonly LonLat[]): Projection {
  if (line.length === 0) throw new Error("経路の点がありません");
  if (line.length === 1) return { along: 0, offset: haversine(p, line[0]), point: line[0] };

  let best: Projection = { along: 0, offset: Number.POSITIVE_INFINITY, point: line[0] };
  let walked = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const segLen = haversine(a, b);
    // a を原点にした平面座標（m）
    const kx = Math.cos(toRad((a[1] + b[1] + p[1]) / 3)) * toRad(1) * EARTH_RADIUS_M;
    const ky = toRad(1) * EARTH_RADIUS_M;
    const bx = (b[0] - a[0]) * kx;
    const by = (b[1] - a[1]) * ky;
    const px = (p[0] - a[0]) * kx;
    const py = (p[1] - a[1]) * ky;
    const len2 = bx * bx + by * by;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (px * bx + py * by) / len2));
    const q: LonLat = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const offset = haversine(p, q);
    if (offset < best.offset) best = { along: walked + segLen * t, offset, point: q };
    walked += segLen;
  }
  return best;
}

/** 始点から distance m 進んだ折れ線上の点 */
export function pointAlong(line: readonly LonLat[], distance: number): LonLat {
  if (line.length === 0) throw new Error("経路の点がありません");
  if (distance <= 0 || line.length === 1) return line[0];
  let walked = 0;
  for (let i = 1; i < line.length; i++) {
    const seg = haversine(line[i - 1], line[i]);
    if (walked + seg >= distance) {
      const t = seg === 0 ? 0 : (distance - walked) / seg;
      const a = line[i - 1];
      const b = line[i];
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    walked += seg;
  }
  return line[line.length - 1];
}

export interface BBox {
  west: number;
  south: number;
  east: number;
  north: number;
}

/** 折れ線を margin m 広げた外接矩形。粗い絞り込み用 */
export function bboxAround(line: readonly LonLat[], margin = 0): BBox {
  let west = Number.POSITIVE_INFINITY;
  let south = Number.POSITIVE_INFINITY;
  let east = Number.NEGATIVE_INFINITY;
  let north = Number.NEGATIVE_INFINITY;
  for (const [lon, lat] of line) {
    west = Math.min(west, lon);
    east = Math.max(east, lon);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  const dLat = margin / (toRad(1) * EARTH_RADIUS_M);
  const midLat = (south + north) / 2;
  const dLon = margin / (toRad(1) * EARTH_RADIUS_M * Math.max(0.01, Math.cos(toRad(midLat))));
  return { west: west - dLon, south: south - dLat, east: east + dLon, north: north + dLat };
}

export function inBBox(p: LonLat, b: BBox): boolean {
  return p[0] >= b.west && p[0] <= b.east && p[1] >= b.south && p[1] <= b.north;
}
