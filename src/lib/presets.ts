// 「例の帰り道」。区役所のあたりを結んだだけの例で、特定の駅や鉄道会社のデータは使っていない。
import type { LonLat } from "./geo.ts";

export interface Preset {
  id: string;
  label: string;
  from: { name: string; point: LonLat };
  to: { name: string; point: LonLat };
}

export const PRESETS: readonly Preset[] = [
  {
    id: "chiyoda-suginami",
    label: "千代田区 → 杉並区（西へ約 11 km）",
    from: { name: "千代田区のあたり", point: [139.7536, 35.694] },
    to: { name: "杉並区のあたり", point: [139.6364, 35.6995] },
  },
  {
    id: "minato-setagaya",
    label: "港区 → 世田谷区（南西へ約 9 km）",
    from: { name: "港区のあたり", point: [139.7516, 35.6581] },
    to: { name: "世田谷区のあたり", point: [139.6532, 35.6464] },
  },
  {
    id: "chuo-edogawa",
    label: "中央区 → 江戸川区（東へ約 9 km）",
    from: { name: "中央区のあたり", point: [139.772, 35.6707] },
    to: { name: "江戸川区のあたり", point: [139.8683, 35.7067] },
  },
  {
    id: "shinjuku-nerima",
    label: "新宿区 → 練馬区（北西へ約 8 km）",
    from: { name: "新宿区のあたり", point: [139.7036, 35.6938] },
    to: { name: "練馬区のあたり", point: [139.6517, 35.7356] },
  },
];
