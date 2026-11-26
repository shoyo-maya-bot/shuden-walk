// 公開の OSRM 互換ルーティング（既定は FOSSGIS の徒歩プロファイル）を「試用」として使う。
// 押したときだけ 1 回送る。使えないときは直線に戻る。
import { isLonLat, type LonLat } from "./geo.ts";

/** 外部に送る座標の桁数（小数 5 桁 ≒ 約 1 m 単位） */
export const ROUTE_COORD_DIGITS = 5;

/** OSRM の route サービスの URL を作る。base は `.../route/v1/<profile>` まで */
export function buildRouteUrl(base: string, from: LonLat, to: LonLat): string {
  const coord = (p: LonLat) => `${p[0].toFixed(ROUTE_COORD_DIGITS)},${p[1].toFixed(ROUTE_COORD_DIGITS)}`;
  const trimmed = base.replace(/\/+$/, "");
  return `${trimmed}/${coord(from)};${coord(to)}?overview=full&geometries=geojson&steps=false&alternatives=false`;
}

export interface WalkRoute {
  line: LonLat[];
  distanceM: number;
  /** サーバーが返した所要時間（秒）。参考値 */
  durationS: number;
}

const MAX_POINTS = 20_000;

/** OSRM の応答を検査して経路にする。形がおかしいときは null */
export function parseRoute(json: unknown): WalkRoute | null {
  if (!json || typeof json !== "object") return null;
  const r = json as { code?: unknown; routes?: unknown };
  if (r.code !== "Ok" || !Array.isArray(r.routes) || r.routes.length === 0) return null;
  const route = r.routes[0] as { geometry?: { coordinates?: unknown }; distance?: unknown; duration?: unknown };
  const coords = route.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2 || coords.length > MAX_POINTS) return null;
  const line: LonLat[] = [];
  for (const c of coords) {
    if (!isLonLat(c)) return null;
    line.push([c[0], c[1]]);
  }
  const distanceM = typeof route.distance === "number" && Number.isFinite(route.distance) ? route.distance : NaN;
  const durationS = typeof route.duration === "number" && Number.isFinite(route.duration) ? route.duration : 0;
  if (!(distanceM >= 0)) return null;
  return { line, distanceM, durationS: Math.max(0, durationS) };
}

/**
 * 外部サーバーへの問い合わせの間隔を空けるための門番。
 * 前回から minIntervalMs たっていなければ、あと何 ms 待てばよいかを返す。
 */
export class RateGate {
  private last = Number.NEGATIVE_INFINITY;
  /**
   * @param store 前回送った時刻を保存する先（localStorage など）。渡すと、ページを開き直しても間隔が効く
   */
  constructor(
    private readonly minIntervalMs: number,
    private readonly now: () => number = () => Date.now(),
    private readonly store?: { get(): string | null; set(value: string): void },
  ) {}

  private lastSent(): number {
    const saved = Number(this.store?.get() ?? Number.NaN);
    // 未来の時刻が保存されていたら（端末の時計が戻ったなど）、今送ったものとみなす
    const fromStore = Number.isFinite(saved) ? Math.min(saved, this.now()) : Number.NEGATIVE_INFINITY;
    return Math.max(this.last, fromStore);
  }

  /** 送ってよければ 0 を返して記録する。だめなら待ち時間（ms） */
  take(): number {
    const t = this.now();
    const wait = this.lastSent() + this.minIntervalMs - t;
    if (wait > 0) return Math.ceil(wait);
    this.last = t;
    this.store?.set(String(t));
    return 0;
  }
}
