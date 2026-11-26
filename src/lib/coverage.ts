// チェックポイントの候補選びと、データが足りないことの知らせ。
import type { Along } from "./corridor.ts";
import {
  checkpointExclusion,
  type Hazard,
  municipalityCode,
  type ShelterFeature,
  type ShelterMeta,
} from "./shelters.ts";

/** 対象の災害。"all" は種類を問わず指定避難所も含める */
export type HazardFilter = Hazard | "all";

export interface CandidateSplit {
  usable: ShelterFeature[];
  excluded: { feature: ShelterFeature; reason: string }[];
}

/**
 * チェックポイントの候補にする施設を選ぶ。
 * - 災害を選んだときは、その災害に対応した指定緊急避難場所だけ
 * - 受入対象者の指定がある施設・位置が資料によってずれている施設は、候補から外す（理由つき）
 */
export function selectCandidates(features: readonly ShelterFeature[], filter: HazardFilter): CandidateSplit {
  const usable: ShelterFeature[] = [];
  const excluded: CandidateSplit["excluded"] = [];
  for (const f of features) {
    const p = f.properties;
    if (filter !== "all" && !(p.kinds.includes("emergency") && p.hazards.includes(filter))) continue;
    const reason = checkpointExclusion(f);
    if (reason) excluded.push({ feature: f, reason });
    else usable.push(f);
  }
  return { usable, excluded };
}

/** 指定緊急避難場所のデータが公開されていない市区町村 */
export function emergencyMissing(meta: ShelterMeta | undefined): { code: string; name: string }[] {
  return (meta?.municipalities ?? []).filter((m) => /指定避難所データのみ/.test(m.note ?? ""));
}

/** 経路の近くにある施設から、指定緊急避難場所のデータが無い市区町村を通っていそうかを調べる */
export function missingAlongRoute(nearby: readonly ShelterFeature[], meta: ShelterMeta | undefined): string[] {
  const missing = emergencyMissing(meta);
  if (missing.length === 0) return [];
  const codes = new Set(nearby.map(municipalityCode));
  return missing.filter((m) => codes.has(m.code)).map((m) => m.name);
}

export interface Gap {
  from: number;
  to: number;
}

/**
 * 経路上で、候補が minGap m 以上続けて無い区間（出発地・目的地の端も含む）。
 * along は経路の線の上の距離（m）。
 */
export function findGaps<T>(candidates: readonly Along<T>[], lineLength: number, minGap: number): Gap[] {
  const points = [...candidates.map((c) => c.along)].sort((a, b) => a - b);
  const stops = [0, ...points, lineLength];
  const gaps: Gap[] = [];
  for (let i = 1; i < stops.length; i++) {
    if (stops[i] - stops[i - 1] >= minGap) gaps.push({ from: stops[i - 1], to: stops[i] });
  }
  return gaps;
}
