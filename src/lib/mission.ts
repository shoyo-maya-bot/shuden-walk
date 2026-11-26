// 帰宅ミッションの見込み（時間・カロリー・距離による帰宅の難しさの目安）。

export type PaceId = "slow" | "normal" | "brisk";

export interface Pace {
  id: PaceId;
  label: string;
  kmh: number;
  /** 身体活動の強さ（メッツ）。出典: 健康長寿ネット「運動強度とエネルギー消費量」の歩行の値 */
  mets: number;
}

export const PACES: Record<PaceId, Pace> = {
  slow: { id: "slow", label: "ゆっくり（時速 3 km）", kmh: 3, mets: 2.0 },
  normal: { id: "normal", label: "ふつう（時速 4 km）", kmh: 4, mets: 3.0 },
  brisk: { id: "brisk", label: "早歩き（時速 4.8 km）", kmh: 4.8, mets: 3.5 },
};

/**
 * 直線距離から道のりを見積もるときの係数。根拠のある値ではなく、このアプリの仮置き。
 * 実際の道のりは「徒歩ルートを試す」で確かめる。
 */
export const DETOUR_FACTOR = 1.2;

/** 1 時間歩くごとに入れる休憩（分） */
export const REST_MINUTES_PER_HOUR = 10;

export interface Estimate {
  distanceM: number;
  walkMinutes: number;
  /** 休憩を入れた所要時間（分） */
  totalMinutes: number;
  kcal: number;
}

/**
 * 距離・歩く速さ・体重から所要時間と消費カロリーを見積もる。
 * カロリーは「メッツ × 体重(kg) × 時間(h)」（1 メッツ ≒ 体重 1 kg あたり 1 時間に 1 kcal とみなす簡易式）。
 * メッツは安静時を 1 とした強さなので、この値は安静にしていても使う分を含む。
 */
export function estimate(distanceM: number, pace: Pace, weightKg: number): Estimate {
  const d = Math.max(0, distanceM);
  const hours = d / 1000 / pace.kmh;
  const walkMinutes = hours * 60;
  const rests = Math.max(0, Math.ceil(walkMinutes / 60) - 1);
  const w = clamp(weightKg, 20, 200);
  return {
    distanceM: d,
    walkMinutes,
    totalMinutes: walkMinutes + rests * REST_MINUTES_PER_HOUR,
    kcal: pace.mets * w * hours,
  };
}

export type BandId = "near" | "ok" | "hard" | "stay";

export interface Band {
  id: BandId;
  title: string;
  /** 中央防災会議の想定に当てはめたときの「帰宅困難となる人の割合」（%） */
  difficultPercent: number;
  message: string;
}

/**
 * 距離による帰宅の難しさの目安。
 * 中央防災会議 首都直下地震対策専門調査会の想定（京都府「帰宅困難者対策」のページで紹介）:
 * 10 km 以内は帰宅可能、10〜20 km は 1 km 長くなるごとに帰宅困難となる人の割合が 10% 増加、20 km 以上は帰宅困難。
 * 災害時の想定であって、平時の夜道の安全を保証するものではない。
 */
export function distanceBand(distanceM: number): Band {
  const km = distanceM / 1000;
  const difficultPercent = Math.round(clamp((km - 10) * 10, 0, 100));
  if (km <= 5) {
    return {
      id: "near",
      title: "ご近所ナイトウォーク",
      difficultPercent,
      message: "歩いて帰れる距離。明るい道を選んで。",
    };
  }
  if (km <= 10) {
    return {
      id: "ok",
      title: "夜歩きチャレンジ",
      difficultPercent,
      message:
        "10 km 以内は、災害時の想定で「帰宅可能」とされる距離。ただし大きな災害の直後は、むやみに移動を開始せず、安全な場所で待つのが基本。",
    };
  }
  if (km < 20) {
    return {
      id: "hard",
      title: "長距離ミッション",
      difficultPercent,
      message: `災害時の想定では、この距離だと約 ${difficultPercent}% の人が帰宅困難になる計算（発災直後は、むやみに移動を開始しないのが基本）。平時なら、途中で休める場所を多めに。`,
    };
  }
  return {
    id: "stay",
    title: "朝を待つのも作戦",
    difficultPercent,
    message:
      "20 km 以上は、災害時の想定では「帰宅困難」。無理に歩かず、朝まで過ごせる場所を探す判断も（発災直後は、むやみに移動を開始しないのが基本）。",
  };
}

export interface Progress {
  walkedM: number;
  remainingM: number;
  ratio: number;
  minutes: number;
  kcal: number;
}

/** 経路のうち walkedM 歩いたときの進み具合 */
export function progress(totalM: number, walkedM: number, pace: Pace, weightKg: number): Progress {
  const walked = clamp(walkedM, 0, Math.max(0, totalM));
  const e = estimate(walked, pace, weightKg);
  return {
    walkedM: walked,
    remainingM: Math.max(0, totalM - walked),
    ratio: totalM > 0 ? walked / totalM : 0,
    minutes: e.totalMinutes,
    kcal: e.kcal,
  };
}

export function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}
