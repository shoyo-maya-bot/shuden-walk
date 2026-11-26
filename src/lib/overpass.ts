// OpenStreetMap（Overpass API）から、途中で休めそうな場所（トイレ・24 時間の店・公園など）を探す。
// 利用者が「周辺を探す」を押したときだけ、1 回だけ問い合わせる（自動で何度も送らない）。
import { haversine, isLonLat, type LonLat } from "./geo.ts";

export type PoiCategory = "toilet" | "store24" | "rest";

export const POI_LABELS: Record<PoiCategory, string> = {
  toilet: "トイレ",
  store24: "24 時間の店",
  rest: "休める場所",
};

const CATEGORIES = new Set<PoiCategory>(["toilet", "store24", "rest"]);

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
/** 画面に出す最大件数（中心から近い順） */
export const MAX_RESULTS = 300;
/** サーバーから受け取る最大件数。多めに受け取り、近い順に並べてから MAX_RESULTS に絞る */
export const MAX_ELEMENTS = 3000;
/** 外部に送る座標の桁数（小数 4 桁 ≒ 約 10 m 単位） */
export const COORD_DIGITS = 4;

/**
 * 「24 時間・毎日」とみなす opening_hours の書き方。問い合わせ文と is24h の両方でこの 1 つを使う。
 * 「24/7」「Mo-Su 00:00-24:00」「00:00-24:00」（大文字小文字・前後と区切りの空白のゆれを許す）
 */
export const OPENING_24H_PATTERN = "^ *(24/7|mo-su *00:00 *- *24:00|00:00 *- *24:00) *$";
const OPENING_24H = new RegExp(OPENING_24H_PATTERN, "i");

/** 使えないトイレ（私有・客専用・利用不可）の access の値 */
export const TOILET_EXCLUDED_ACCESS = "^(private|customers|no)$";
const TOILET_EXCLUDED = new RegExp(TOILET_EXCLUDED_ACCESS);

/** 問い合わせ文。中心から radius m 以内のトイレ・24 時間の店・休める場所 */
export function buildQuery(center: LonLat, radiusM: number): string {
  const r = Math.round(Math.min(MAX_RADIUS_M, Math.max(50, radiusM)));
  const lat = center[1].toFixed(COORD_DIGITS);
  const lon = center[0].toFixed(COORD_DIGITS);
  const around = `(around:${r},${lat},${lon})`;
  const h24 = `["opening_hours"~"${OPENING_24H_PATTERN}",i]`;
  return [
    "[out:json][timeout:20];",
    "(",
    `  nwr["amenity"="toilets"]["access"!~"${TOILET_EXCLUDED_ACCESS}"]${around};`,
    `  nwr${h24}["shop"~"^(convenience|supermarket)$"]${around};`,
    `  nwr${h24}["amenity"~"^(fast_food|restaurant|cafe|fuel)$"]${around};`,
    `  nwr["amenity"="shelter"]${around};`,
    `  nwr["leisure"="park"]${around};`,
    ");",
    `out center ${MAX_ELEMENTS};`,
  ].join("\n");
}

/** opening_hours が「24 時間・毎日」か。細かい規則（曜日ごと・祝日など）は解釈しない */
export function is24h(openingHours: string | undefined): boolean {
  return typeof openingHours === "string" && OPENING_24H.test(openingHours);
}

type Tags = Record<string, string>;

export function categorize(tags: Tags): PoiCategory | null {
  if (tags.amenity === "toilets") return TOILET_EXCLUDED.test(tags.access ?? "") ? null : "toilet";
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
    parts.push(tags.leisure === "park" ? "公園（夜は閉まる公園もあります）" : "あずまや・屋根");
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

/**
 * Overpass の JSON 応答から、使える場所だけを取り出す。
 * center を渡すと、中心から近い順に並べてから MAX_RESULTS 件に絞る（遠い場所のせいで近い場所が落ちないように）。
 */
export function parseOverpass(json: unknown, opts: { sample?: boolean; center?: LonLat } = {}): Poi[] {
  if (!json || typeof json !== "object") return [];
  const elements = (json as { elements?: unknown }).elements;
  if (!Array.isArray(elements)) return [];
  const out: Poi[] = [];
  const seen = new Set<string>();
  for (const el of elements.slice(0, MAX_ELEMENTS)) {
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
  }
  if (opts.center) {
    const center = opts.center;
    out.sort((a, b) => haversine(center, a.point) - haversine(center, b.point));
  }
  return out.slice(0, MAX_RESULTS);
}

/** 中心から近い順に並べる */
export function sortByDistance(pois: readonly Poi[], center: LonLat): (Poi & { distance: number })[] {
  return pois.map((p) => ({ ...p, distance: haversine(center, p.point) })).sort((a, b) => a.distance - b.distance);
}

/** 同じ場所を何度も問い合わせないための、丸めた中心と半径のキー（約 100 m 単位） */
export function cacheKey(center: LonLat, radiusM: number): string {
  return `${center[0].toFixed(3)},${center[1].toFixed(3)},${Math.round(radiusM)}`;
}

/** 保存先（sessionStorage・localStorage と同じ形）。テストでは Map で代わりをする */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** 保存しておいた場所を読み直すときの検査（壊れた値・知らない値は捨てる） */
export function revivePoi(v: unknown): Poi | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.category !== "string" || !CATEGORIES.has(o.category as PoiCategory)) return null;
  if (!isLonLat(o.point)) return null;
  const id = clean(o.id);
  const osmUrl =
    typeof o.osmUrl === "string" && /^https:\/\/www\.openstreetmap\.org\/(node|way|relation)\/\d+$/.test(o.osmUrl)
      ? o.osmUrl
      : "";
  return {
    id,
    category: o.category as PoiCategory,
    name: clean(o.name) || POI_LABELS[o.category as PoiCategory],
    point: [o.point[0], o.point[1]],
    detail: clean(o.detail),
    osmUrl,
    sample: false,
  };
}

/**
 * 取得した結果を、ページを開き直しても使えるように保存する（同じ場所を何度も問い合わせない）。
 * 保存できない環境では、ページを開いているあいだだけ覚える。
 */
export class PoiCache {
  private memory = new Map<string, { t: number; pois: Poi[] }>();
  constructor(
    private readonly kv: KeyValueStore | null,
    private readonly now: () => number = () => Date.now(),
    private readonly ttlMs = 60 * 60 * 1000,
    private readonly maxEntries = 20,
    private readonly storageKey = "shuden-walk:poi-cache",
  ) {}

  private load(): Record<string, { t: number; pois: unknown[] }> {
    if (!this.kv) return {};
    try {
      const raw = JSON.parse(this.kv.getItem(this.storageKey) ?? "{}");
      return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    } catch {
      return {};
    }
  }

  get(key: string): Poi[] | null {
    const mem = this.memory.get(key);
    const entry = mem ?? this.load()[key];
    if (!entry || typeof entry.t !== "number" || !Array.isArray(entry.pois)) return null;
    if (this.now() - entry.t > this.ttlMs) return null;
    return entry.pois.map(revivePoi).filter((p): p is Poi => p !== null);
  }

  set(key: string, pois: Poi[]) {
    const entry = { t: this.now(), pois };
    this.memory.set(key, entry);
    if (!this.kv) return;
    const all = { ...this.load(), [key]: entry };
    const kept = Object.entries(all)
      .filter(([, v]) => v && typeof v.t === "number" && this.now() - v.t <= this.ttlMs)
      .sort((a, b) => b[1].t - a[1].t)
      .slice(0, this.maxEntries);
    try {
      this.kv.setItem(this.storageKey, JSON.stringify(Object.fromEntries(kept)));
    } catch {
      // 保存できなくても、メモリには残っている
    }
  }
}
