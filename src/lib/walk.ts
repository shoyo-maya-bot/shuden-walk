// 「歩いてみる」の計算（画面から切り出した純粋な関数）。
import { DETOUR_FACTOR } from "./mission.ts";

/**
 * 画面に出す道のり ÷ 経路の線の長さ。
 * 徒歩ルートはそのままの長さ（1）、直線は道の曲がりを見込んだ仮の係数をかける。
 */
export function distanceScale(isWalkRoute: boolean): number {
  return isWalkRoute ? 1 : DETOUR_FACTOR;
}

/**
 * チェックポイントを通過したか。どちらも「画面に出す道のり」で比べる。
 * まだ歩き出していない（0 m）ときは、出発地のそばのチェックポイントも通過扱いにしない。
 */
export function isPassed(checkpointAt: number, walked: number): boolean {
  return walked > 0 && checkpointAt <= walked;
}

/** 通過したチェックポイントの数（checkpointAt は出発地から近い順） */
export function countPassed(checkpointAt: readonly number[], walked: number): number {
  return checkpointAt.filter((at) => isPassed(at, walked)).length;
}

/** 次のチェックポイントの番号（0 始まり）。全部通過していたら -1 */
export function nextIndex(checkpointAt: readonly number[], walked: number): number {
  return checkpointAt.findIndex((at) => !isPassed(at, walked));
}

/** 経路のどのあたりかの言い方。線の端に投影された（経路の手前・先にある）ときはそう書く */
export function positionLabel(
  alongOnLine: number,
  lineLength: number,
  scale: number,
  formatter: (m: number) => string,
) {
  if (alongOnLine <= 1) return "出発地のそば";
  if (alongOnLine >= lineLength - 1) return "目的地のそば";
  return `出発から ${formatter(alongOnLine * scale)}`;
}
