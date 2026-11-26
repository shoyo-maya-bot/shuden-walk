// OpenStreetMap（Overpass API）から「途中で寄れる場所」を探す。
// 利用者が「周辺を探す」を押したときだけ、1 回だけ問い合わせる（自動で何度も送らない）。
import { haversine, isLonLat, type LonLat } from "./geo.ts";

export type PoiCategory = "toilet" | "store24" | "rest";

export const POI_LABELS: Record<PoiCategory, string> = {
  toilet: "トイレ",
  store24: "24 時間の店",
  rest: "休める場所",
};

export interface Poi {
  id: string;
  category: PoiCategory;
  name: string;
  point: LonLat;
  /** 元のタグから画面に出す短い説明（営業時間など） */
  detail: string;
  /** OSM の要素への URL（sample のときは空） */
  osmUrl: string;
  sample: boolean;
}

export const MAX_RADIUS_M = 1000;
export const MAX_RESULTS = 300;

/** 問い合わせ文。中心から radius m 以内のトイレ・24 時間の店・休める場所 */
export function buildQuery(center: LonLat, radiusM: number): string {
  const r = Math.round(Math.min(MAX_RADIUS_M, Math.max(50, radiusM)));
  const lat = center[1].toFixed(6);
  const lon = center[0].toFixed(6);
  const around = `(around:${r},${lat},${lon})`;
  return [
    "[out:json][timeout:20];",
    "(",
    `  nwr["amenity"="toilets"]${around};`,
    `  nwr["opening_hours"="24/7"]["shop"~"^(convenience|supermarket)$"]${around};`,
    `  nwr["opening_hours"="24/7"]["amenity"~"^(fast_food|restaurant|cafe|fuel)$"]${around};`,
    `  nwr["amenity"="shelter"]${around};`,
    `  nwr["leisure"="park"]${around};`,
    ");",
    `out center ${MAX_RESULTS};`,
  ].join("\n");
}

/** opening_hours が「24 時間・毎日」か。OSM の書き方の主なゆれだけを受け付ける（細かい規則は解釈しない） */
export function is24h(openingHours: string | undefined): boolean {
  if (!openingHours) return false;
  const v = openingHours.replace(/\s+/g, "").toLowerCase();
  return v === "24/7" || v === "mo-su00:00-24:00" || v === "00:00-24:00";
}

type Tags = Record<string, string>;

export function categorize(tags: Tags): PoiCategory | null {
  if (tags.amenity === "toilets") return "toilet";
  const store = tags.shop === "convenience" || tags.shop === "supermarket";
  const food = ["fast_food", "restaurant", "cafe", "fuel"].includes(tags.amenity ?? "");
  if ((store || food) && is24h(tags.opening_hours)) return "store24";
  if (tags.amenity === "shelter" || tags.leisure === "park") return "rest";
  return null;
}

function describe(category: PoiCategory, tags: Tags): string {
  const parts: string[] = [];
  if (category === "toilet") {
    if (tags.wheelchair === "yes") parts.push("車いす可");
    if (tags.fee === "yes") parts.push("有料");
    if (tags.opening_hours) parts.push(`営業: ${tags.opening_hours}`);
  } else if (category === "store24") {
    parts.push("24 時間（OSM の登録）");
    if (tags.toilets === "yes") parts.push("トイレあり（登録）");
  } else {
    parts.push(tags.leisure === "park" ? "公園" : "あずまや・屋根");
    if (tags.opening_hours) parts.push(`開放: ${tags.opening_hours}`);
  }
  return parts.join(" / ");
}

const MAX_TEXT = 80;
/** 制御文字を除いて短くする */
const clean = (v: unknown) =>
  typeof v === "string"
    ? [...v]
        .filter((ch) => (ch.codePointAt(0) ?? 0) >= 0x20)
        .join("")
        .slice(0, MAX_TEXT)
    : "";

/** Overpass の JSON 応答から、使える場所だけを取り出す */
export function parseOverpass(json: unknown, opts: { sample?: boolean } = {}): Poi[] {
  if (!json || typeof json !== "object") return [];
  const elements = (json as { elements?: unknown }).elements;
  if (!Array.isArray(elements)) return [];
  const out: Poi[] = [];
  const seen = new Set<string>();
  for (const el of elements.slice(0, MAX_RESULTS * 2)) {
    if (!el || typeof el !== "object") continue;
    const e = el as { type?: unknown; id?: unknown; lat?: unknown; lon?: unknown; center?: unknown; tags?: unknown };
    const type = e.type === "node" || e.type === "way" || e.type === "relation" ? e.type : null;
    if (!type || typeof e.id !== "number") continue;
    const c = (e.center ?? e) as { lat?: unknown; lon?: unknown };
    const point: unknown = [c.lon, c.lat];
    if (!isLonLat(point)) continue;
    const rawTags = e.tags && typeof e.tags === "object" ? (e.tags as Record<string, unknown>) : {};
    const tags: Tags = {};
    for (const [k, v] of Object.entries(rawTags)) if (typeof v === "string") tags[k] = v;
    const category = categorize(tags);
    if (!category) continue;
    const id = `${type}/${e.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      category,
      name: clean(tags["name:ja"] ?? tags.name) || POI_LABELS[category],
      point,
      detail: describe(category, tags),
      osmUrl: opts.sample ? "" : `https://www.openstreetmap.org/${id}`,
      sample: Boolean(opts.sample),
    });
    if (out.length >= MAX_RESULTS) break;
  }
  return out;
}

/** 中心から近い順に並べる */
export function sortByDistance(pois: readonly Poi[], center: LonLat): (Poi & { distance: number })[] {
  return pois.map((p) => ({ ...p, distance: haversine(center, p.point) })).sort((a, b) => a.distance - b.distance);
}

/** 同じ場所を何度も問い合わせないための、丸めた中心と半径のキー（約 100 m 単位） */
export function cacheKey(center: LonLat, radiusM: number): string {
  return `${center[0].toFixed(3)},${center[1].toFixed(3)},${Math.round(radiusM)}`;
}
