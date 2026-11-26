// 国土地理院「指定緊急避難場所データ」「指定避難所データ」（GeoJSON）を、地図で使う軽い形に変換する。
// ビルド時のスクリプト（scripts/fetch-shelters.mjs）と、ブラウザでの読み込み検査の両方で使う。
import { haversine, isLonLat, type LonLat } from "./geo.ts";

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

/**
 * emergency = 指定緊急避難場所（災害の危険から命を守るために緊急的に避難する場所）
 * evacuation = 指定避難所（災害の危険がなくなるまでの一時的な避難施設）
 */
export type ShelterKind = "emergency" | "evacuation";

export interface ShelterProps {
  id: string;
  name: string;
  address: string;
  kinds: ShelterKind[];
  hazards: Hazard[];
  /** 国土地理院データの「備考」「その他市町村長が必要と認める事項」（開設しない条件・工事中など） */
  remarks: string[];
  /** 指定避難所の「受入対象者」（空なら記載なし）。記載のある施設は誰でも行ける場所とは限らない */
  accept: string;
  /** 同じ名称・住所なのに、緊急避難場所と避難所のデータで位置がずれていたときの距離（m） */
  conflictM?: number;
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

export interface PositionConflict {
  name: string;
  address: string;
  distanceM: number;
}

export interface ConvertStats {
  input: number;
  skipped: number;
  merged: number;
  /** 位置が MERGE_MAX_M より離れていて、まとめなかった組の数 */
  conflicts: number;
  conflictList: PositionConflict[];
  output: number;
}

/** 同じ名称・住所でも、これより離れていたら同じ施設としてまとめない（m） */
export const MERGE_MAX_M = 100;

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

const addUnique = (list: string[], v: string) => {
  if (v && !list.includes(v)) list.push(v);
};

/**
 * 国土地理院の GeoJSON（市町村別）を 1 つの軽い FeatureCollection にまとめる。
 * - 同じ名称・住所で、位置が MERGE_MAX_M 以内の施設は 1 つにまとめ、種別（緊急避難場所／避難所）を両方持たせる
 * - 同じ名称・住所なのに位置が離れている組はまとめず、両方に conflictM（ずれの距離）を付ける（どちらが正しいか決められないため）
 * - 備考・受入対象者は捨てずに残す
 */
export function convertGsi(
  input: { emergency?: unknown[]; evacuation?: unknown[] },
  meta: ShelterMeta,
): { collection: ShelterCollection; stats: ConvertStats } {
  const byKey = new Map<string, ShelterFeature[]>();
  const stats: ConvertStats = { input: 0, skipped: 0, merged: 0, conflicts: 0, conflictList: [], output: 0 };
  let serial = 0;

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
      const remarks: string[] = [];
      addUnique(remarks, text(props.備考));
      addUnique(remarks, text(props.その他市町村長が必要と認める事項));
      const accept = kind === "evacuation" ? text(props.受入対象者) : "";

      const key = facilityKey(name, address);
      const group = byKey.get(key) ?? [];
      const near = group.find((g) => haversine(g.geometry.coordinates, point) <= MERGE_MAX_M);
      if (near) {
        stats.merged++;
        const p = near.properties;
        if (!p.kinds.includes(kind)) p.kinds.push(kind);
        for (const h of hazards) if (!p.hazards.includes(h)) p.hazards.push(h);
        for (const r of remarks) addUnique(p.remarks, r);
        if (accept) p.accept = p.accept ? [...new Set([...p.accept.split("・"), accept])].join("・") : accept;
        // 位置は緊急避難場所のものを使う（100 m 以内のずれなので、どちらでも大きな差はない）
        if (kind === "emergency") near.geometry.coordinates = point;
        continue;
      }
      const feature: ShelterFeature = {
        type: "Feature",
        geometry: { type: "Point", coordinates: point },
        properties: {
          id: text(props.共通ID) || `${kind}-${++serial}`,
          name,
          address,
          kinds: [kind],
          hazards,
          remarks,
          accept,
        },
      };
      if (group.length > 0) {
        const distanceM = Math.round(Math.min(...group.map((g) => haversine(g.geometry.coordinates, point))));
        stats.conflicts++;
        stats.conflictList.push({ name, address, distanceM });
        for (const g of [...group, feature]) {
          g.properties.conflictM = Math.max(g.properties.conflictM ?? 0, distanceM);
        }
      }
      group.push(feature);
      byKey.set(key, group);
    }
  };

  for (const fc of input.emergency ?? []) add("emergency", fc);
  for (const fc of input.evacuation ?? []) add("evacuation", fc);

  const hazardOrder = Object.values(HAZARD_COLUMNS) as Hazard[];
  const features = [...byKey.values()].flat().sort((a, b) => a.properties.id.localeCompare(b.properties.id));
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
    const remarks = (Array.isArray(p.remarks) ? p.remarks : [])
      .map((r) => text(r).slice(0, 300))
      .filter(Boolean)
      .slice(0, 5);
    const conflict = typeof p.conflictM === "number" && Number.isFinite(p.conflictM) ? Math.round(p.conflictM) : 0;
    features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: point },
      properties: {
        id: text(p.id).slice(0, 40),
        name,
        address: text(p.address).slice(0, 200),
        kinds: kinds.length > 0 ? kinds : ["evacuation"],
        hazards: kinds.includes("emergency") ? hazards : [],
        remarks,
        accept: text(p.accept).slice(0, 120),
        ...(conflict > 0 ? { conflictM: conflict } : {}),
      },
    });
  }
  return { type: "FeatureCollection", meta, features };
}

/** 市区町村コード（5 桁）。共通ID（E + 市区町村コード + …）から取る */
export function municipalityCode(f: ShelterFeature): string {
  const m = /^E(\d{5})/.exec(f.properties.id);
  return m ? m[1] : "";
}

/** その施設を、この地図でチェックポイントの候補にしてよいか（理由つき） */
export function checkpointExclusion(f: ShelterFeature): string | null {
  if (f.properties.accept) return `受入対象者の指定あり（${f.properties.accept}）`;
  if (f.properties.conflictM) return `資料によって位置が約 ${f.properties.conflictM} m ずれている`;
  return null;
}
