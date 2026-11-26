// 国土地理院「指定緊急避難場所データ」「指定避難所データ」（GeoJSON）を、地図で使う軽い形に変換する。
// ビルド時のスクリプト（scripts/fetch-shelters.mjs）と、ブラウザでの読み込み検査の両方で使う。
import { isLonLat, type LonLat } from "./geo.ts";

/** 指定緊急避難場所が対象とする異常な現象（国土地理院の列名 → 短いキー） */
export const HAZARD_COLUMNS = {
  洪水: "flood",
  "崖崩れ、土石流及び地滑り": "landslide",
  高潮: "stormSurge",
  地震: "earthquake",
  津波: "tsunami",
  大規模な火事: "fire",
  内水氾濫: "inlandFlood",
  火山現象: "volcano",
} as const;

export type Hazard = (typeof HAZARD_COLUMNS)[keyof typeof HAZARD_COLUMNS];

export const HAZARD_LABELS: Record<Hazard, string> = {
  flood: "洪水",
  landslide: "土砂災害",
  stormSurge: "高潮",
  earthquake: "地震",
  tsunami: "津波",
  fire: "大規模な火事",
  inlandFlood: "内水氾濫",
  volcano: "火山",
};

/** emergency = 指定緊急避難場所（命を守るために逃げる先）、evacuation = 指定避難所（一定期間滞在する施設） */
export type ShelterKind = "emergency" | "evacuation";

export interface ShelterProps {
  id: string;
  name: string;
  address: string;
  kinds: ShelterKind[];
  hazards: Hazard[];
}

export interface ShelterFeature {
  type: "Feature";
  geometry: { type: "Point"; coordinates: LonLat };
  properties: ShelterProps;
}

export interface ShelterMeta {
  /** gsi = 国土地理院のデータを加工したもの、sample = 同梱の架空のサンプル */
  source: "gsi" | "sample";
  region: string;
  generatedAt: string;
  municipalities: { code: string; name: string; updated?: string; note?: string }[];
  attribution: string;
}

export interface ShelterCollection {
  type: "FeatureCollection";
  meta: ShelterMeta;
  features: ShelterFeature[];
}

export interface ConvertStats {
  input: number;
  skipped: number;
  merged: number;
  output: number;
}

/** 日本の陸地をおおまかに囲む範囲。緯度経度の取り違えや 0 の値を落とす */
const JAPAN = { west: 122, east: 154, south: 20, north: 46 };

const round = (v: number, digits = 6) => Math.round(v * 10 ** digits) / 10 ** digits;

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

/** 名称と住所の表記ゆれ（全角半角・空白）をそろえた、同じ施設かどうかを見るためのキー */
export function facilityKey(name: string, address: string): string {
  return `${name}|${address}`.normalize("NFKC").replace(/\s+/g, "");
}

function readPoint(feature: unknown): LonLat | null {
  if (!feature || typeof feature !== "object") return null;
  const geometry = (feature as { geometry?: unknown }).geometry;
  if (!geometry || typeof geometry !== "object") return null;
  const g = geometry as { type?: unknown; coordinates?: unknown };
  if (g.type !== "Point" || !isLonLat(g.coordinates)) return null;
  const [lon, lat] = g.coordinates;
  if (lon < JAPAN.west || lon > JAPAN.east || lat < JAPAN.south || lat > JAPAN.north) return null;
  return [round(lon), round(lat)];
}

function featuresOf(fc: unknown): unknown[] {
  if (!fc || typeof fc !== "object") return [];
  const features = (fc as { features?: unknown }).features;
  return Array.isArray(features) ? features : [];
}

/**
 * 国土地理院の GeoJSON（市町村別）を 1 つの軽い FeatureCollection にまとめる。
 * 同じ名称・住所の施設は 1 つにまとめ、種別（緊急避難場所／避難所）を両方持たせる。
 */
export function convertGsi(
  input: { emergency?: unknown[]; evacuation?: unknown[] },
  meta: ShelterMeta,
): { collection: ShelterCollection; stats: ConvertStats } {
  const byKey = new Map<string, ShelterFeature>();
  const stats: ConvertStats = { input: 0, skipped: 0, merged: 0, output: 0 };

  const add = (kind: ShelterKind, fc: unknown) => {
    for (const f of featuresOf(fc)) {
      stats.input++;
      const point = readPoint(f);
      const props = ((f as { properties?: unknown }).properties ?? {}) as Record<string, unknown>;
      const name = text(props["施設・場所名"]);
      if (!point || !name) {
        stats.skipped++;
        continue;
      }
      const address = text(props.住所);
      const hazards: Hazard[] = [];
      if (kind === "emergency") {
        for (const [column, key] of Object.entries(HAZARD_COLUMNS)) {
          if (text(props[column]) === "1") hazards.push(key);
        }
      }
      const key = facilityKey(name, address);
      const existing = byKey.get(key);
      if (existing) {
        stats.merged++;
        const p = existing.properties;
        if (!p.kinds.includes(kind)) p.kinds.push(kind);
        for (const h of hazards) if (!p.hazards.includes(h)) p.hazards.push(h);
        // 位置は緊急避難場所のものを優先する（逃げ込む場所の位置）
        if (kind === "emergency") existing.geometry.coordinates = point;
        continue;
      }
      byKey.set(key, {
        type: "Feature",
        geometry: { type: "Point", coordinates: point },
        properties: { id: text(props.共通ID) || `${kind}-${byKey.size + 1}`, name, address, kinds: [kind], hazards },
      });
    }
  };

  for (const fc of input.emergency ?? []) add("emergency", fc);
  for (const fc of input.evacuation ?? []) add("evacuation", fc);

  const hazardOrder = Object.values(HAZARD_COLUMNS) as Hazard[];
  const features = [...byKey.values()].sort((a, b) => a.properties.id.localeCompare(b.properties.id));
  for (const f of features) {
    f.properties.kinds.sort();
    f.properties.hazards.sort((a, b) => hazardOrder.indexOf(a) - hazardOrder.indexOf(b));
  }
  stats.output = features.length;
  return { collection: { type: "FeatureCollection", meta, features }, stats };
}

const HAZARD_SET = new Set<string>(Object.values(HAZARD_COLUMNS));
const MAX_FEATURES = 50_000;

/** ブラウザで読み込んだ JSON を検査して、使える施設だけを返す（壊れたデータで画面を崩さない） */
export function parseShelterCollection(json: unknown): ShelterCollection | null {
  if (!json || typeof json !== "object") return null;
  const raw = json as { type?: unknown; meta?: unknown; features?: unknown };
  if (raw.type !== "FeatureCollection" || !Array.isArray(raw.features)) return null;
  const m = (raw.meta ?? {}) as Record<string, unknown>;
  const meta: ShelterMeta = {
    source: m.source === "gsi" ? "gsi" : "sample",
    region: text(m.region).slice(0, 80),
    generatedAt: text(m.generatedAt).slice(0, 40),
    municipalities: Array.isArray(m.municipalities)
      ? m.municipalities.slice(0, 2000).map((x) => {
          const o = (x ?? {}) as Record<string, unknown>;
          return {
            code: text(o.code).slice(0, 10),
            name: text(o.name).slice(0, 40),
            updated: text(o.updated).slice(0, 20) || undefined,
            note: text(o.note).slice(0, 80) || undefined,
          };
        })
      : [],
    attribution: text(m.attribution).slice(0, 400),
  };
  const features: ShelterFeature[] = [];
  for (const f of raw.features.slice(0, MAX_FEATURES)) {
    const point = readPoint(f);
    const p = ((f as { properties?: unknown })?.properties ?? {}) as Record<string, unknown>;
    const name = text(p.name).slice(0, 120);
    if (!point || !name) continue;
    const kinds = (Array.isArray(p.kinds) ? p.kinds : []).filter(
      (k): k is ShelterKind => k === "emergency" || k === "evacuation",
    );
    const hazards = (Array.isArray(p.hazards) ? p.hazards : []).filter((h): h is Hazard => HAZARD_SET.has(h));
    features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: point },
      properties: {
        id: text(p.id).slice(0, 40),
        name,
        address: text(p.address).slice(0, 200),
        kinds: kinds.length > 0 ? kinds : ["evacuation"],
        hazards,
      },
    });
  }
  return { type: "FeatureCollection", meta, features };
}
