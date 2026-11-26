// 外部サービスの設定。ビルド時に .env（VITE_ で始まる項目）で差し替えられる。値は公開される前提（秘密は入れない）。

const env = import.meta.env;

const pick = (v: string | undefined, fallback: string) => (v && v.trim() !== "" ? v.trim() : fallback);

export interface TileConfig {
  id: string;
  label: string;
  url: string;
  attribution: string;
  maxZoom: number;
}

/**
 * OpenStreetMap のデータを使っていることの帰属表示。地図タイルと同じ文字列にしておくと、Leaflet が 1 回だけ表示する。
 * 地理院タイルに切り替えても、Overpass・徒歩ルートの結果を出しているあいだはこれを出し続ける。
 */
export const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';

/** 既定の地図タイル。OpenStreetMap 財団のタイルは「大量アクセス前提にしない」決まりがある（README 参照） */
export const PRIMARY_TILE: TileConfig = {
  id: "primary",
  label: pick(env.VITE_TILE_LABEL, "OpenStreetMap"),
  url: pick(env.VITE_TILE_URL, "https://tile.openstreetmap.org/{z}/{x}/{y}.png"),
  attribution: pick(env.VITE_TILE_ATTRIBUTION, OSM_ATTRIBUTION),
  maxZoom: Number(pick(env.VITE_TILE_MAX_ZOOM, "19")) || 19,
};

/** 切り替えて使える 2 つ目のタイル（国土地理院の地理院タイル・淡色地図） */
export const SECONDARY_TILE: TileConfig = {
  id: "gsi-pale",
  label: "地理院タイル（淡色地図）",
  url: "https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png",
  attribution:
    '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">地理院タイル</a>',
  maxZoom: 18,
};

/** Overpass API（OpenStreetMap のデータを探す）。押したときだけ使う */
export const OVERPASS_URL = pick(env.VITE_OVERPASS_URL, "https://overpass-api.de/api/interpreter");

/** OSRM 互換の徒歩ルーティング（試用）。`.../route/v1/<profile>` まで */
export const ROUTER_URL = pick(env.VITE_ROUTER_URL, "https://routing.openstreetmap.de/routed-foot/route/v1/driving");
export const ROUTER_LABEL = pick(env.VITE_ROUTER_LABEL, "FOSSGIS の OSRM（徒歩）");
/**
 * ルーティングの帰属表示。FOSSGIS の利用条件（https://routing.openstreetmap.de/about.html）に沿って、
 * 提供元と「地図を直す（fix the map）」へのリンクを出す。差し替えたときは提供元の求める表示に変える。
 */
export const ROUTER_ATTRIBUTION = pick(
  env.VITE_ROUTER_ATTRIBUTION,
  '経路: <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noopener">FOSSGIS e.V.</a>（OSRM・試用） / <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">地図の誤りを直す</a>',
);

/** 同じ人が続けて外部サービスに送らないための間隔（ms） */
export const OVERPASS_INTERVAL_MS = 30_000;
export const ROUTER_INTERVAL_MS = 5_000;
