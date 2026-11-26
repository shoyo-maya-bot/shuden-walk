// 経路の近く（N m 以内）にある場所を、経路に沿った順に取り出す。
import { bboxAround, inBBox, type LonLat, projectOnLine } from "./geo.ts";

export interface Along<T> {
  item: T;
  /** 出発地から経路に沿って何 m のところか */
  along: number;
  /** 経路から何 m 離れているか */
  offset: number;
}

/**
 * 経路から maxOffset m 以内の点を、経路に沿った順（出発地に近い順）に返す。
 * まず外接矩形で粗く絞ってから、1 つずつ経路に投影する。
 */
export function alongRoute<T>(
  items: readonly T[],
  pointOf: (item: T) => LonLat,
  route: readonly LonLat[],
  maxOffset: number,
): Along<T>[] {
  if (route.length < 2 || maxOffset <= 0) return [];
  const box = bboxAround(route, maxOffset);
  const out: Along<T>[] = [];
  for (const item of items) {
    const p = pointOf(item);
    if (!inBBox(p, box)) continue;
    const proj = projectOnLine(p, route);
    if (proj.offset <= maxOffset) out.push({ item, along: proj.along, offset: proj.offset });
  }
  return out.sort((a, b) => a.along - b.along || a.offset - b.offset);
}

/**
 * 候補からチェックポイントを選ぶ。経路を spacing m ごとの区間に分け、
 * 区間ごとに経路から一番近いものを 1 つ選ぶ（近い場所が続いて画面が埋まらないように）。
 * 最後に max 個までに減らすときは、間隔ができるだけ均等になるように間引く。
 */
export function pickCheckpoints<T>(candidates: readonly Along<T>[], spacing: number, max: number): Along<T>[] {
  if (candidates.length === 0 || max <= 0) return [];
  const bucketSize = Math.max(1, spacing);
  const buckets = new Map<number, Along<T>>();
  for (const c of candidates) {
    const key = Math.floor(c.along / bucketSize);
    const cur = buckets.get(key);
    if (!cur || c.offset < cur.offset) buckets.set(key, c);
  }
  const picked = [...buckets.values()].sort((a, b) => a.along - b.along);
  if (picked.length <= max) return picked;
  if (max === 1) return [picked[Math.floor(picked.length / 2)]];
  const step = (picked.length - 1) / (max - 1);
  const out: Along<T>[] = [];
  for (let i = 0; i < max; i++) out.push(picked[Math.round(i * step)]);
  return out;
}

/** walked m 歩いた時点で、まだ通過していない最初のチェックポイント */
export function nextCheckpoint<T>(checkpoints: readonly Along<T>[], walked: number): Along<T> | undefined {
  return checkpoints.find((c) => c.along > walked);
}
