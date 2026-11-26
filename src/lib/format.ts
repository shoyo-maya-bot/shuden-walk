// 画面に出す数の書き方

export function formatDistance(m: number): string {
  if (!Number.isFinite(m) || m < 0) return "—";
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  return `${(m / 1000).toFixed(m < 10_000 ? 1 : 0)} km`;
}

export function formatDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes < 0) return "—";
  const total = Math.round(minutes);
  const h = Math.floor(total / 60);
  const min = total % 60;
  if (h === 0) return `${min} 分`;
  return min === 0 ? `${h} 時間` : `${h} 時間 ${min} 分`;
}

export function formatKcal(kcal: number): string {
  if (!Number.isFinite(kcal) || kcal < 0) return "—";
  return `${Math.round(kcal / 10) * 10} kcal`;
}

/** 目安として、カロリーをおにぎり（1 個 約 180 kcal とする仮の値）の個数に直す */
export const RICEBALL_KCAL = 180;
export function riceballs(kcal: number): number {
  return Math.max(0, Math.round((kcal / RICEBALL_KCAL) * 2) / 2);
}

/** 文字列を HTML に入れるときのエスケープ */
export function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c,
  );
}
