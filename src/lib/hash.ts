// URL の # に出発地と目的地を入れて、同じ帰り道を開き直せるようにする（サーバーには送られない）。
import { isLonLat, type LonLat } from "./geo.ts";

export interface HashState {
  from?: LonLat;
  to?: LonLat;
}

function parsePoint(v: string | null): LonLat | undefined {
  if (!v) return undefined;
  const parts = v.split(",").map((s) => Number(s));
  if (parts.length !== 2) return undefined;
  const p: unknown = [parts[0], parts[1]];
  return isLonLat(p) ? p : undefined;
}

export function parseHash(hash: string): HashState {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  return { from: parsePoint(params.get("from")), to: parsePoint(params.get("to")) };
}

export function formatHash(state: HashState): string {
  const params = new URLSearchParams();
  const fmt = (p: LonLat) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`;
  if (state.from) params.set("from", fmt(state.from));
  if (state.to) params.set("to", fmt(state.to));
  const s = params.toString().replace(/%2C/gi, ",");
  return s ? `#${s}` : "";
}
