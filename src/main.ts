import "leaflet/dist/leaflet.css";
import "./style.css";
import L from "leaflet";
import {
  OSM_ATTRIBUTION,
  OVERPASS_INTERVAL_MS,
  OVERPASS_URL,
  PRIMARY_TILE,
  ROUTER_ATTRIBUTION,
  ROUTER_INTERVAL_MS,
  ROUTER_LABEL,
  ROUTER_URL,
  SECONDARY_TILE,
} from "./config.ts";
import { type Along, alongRoute, pickCheckpoints } from "./lib/corridor.ts";
import { findGaps, type HazardFilter, missingAlongRoute, selectCandidates } from "./lib/coverage.ts";
import { escapeHtml, formatDistance, formatDuration, formatKcal, riceballs } from "./lib/format.ts";
import { haversine, type LonLat, lineLength, pointAlong } from "./lib/geo.ts";
import { formatHash, parseHash } from "./lib/hash.ts";
import { DETOUR_FACTOR, distanceBand, estimate, PACES, type PaceId, progress } from "./lib/mission.ts";
import {
  buildQuery,
  cacheKey,
  POI_LABELS,
  type Poi,
  PoiCache,
  type PoiCategory,
  parseOverpass,
  sortByDistance,
} from "./lib/overpass.ts";
import { acceptShelters, poiFallback, shelterFiles } from "./lib/policy.ts";
import { PRESETS } from "./lib/presets.ts";
import { buildRouteUrl, parseRoute, RateGate, type WalkRoute } from "./lib/router.ts";
import {
  HAZARD_LABELS,
  type Hazard,
  parseShelterCollection,
  type ShelterCollection,
  type ShelterFeature,
} from "./lib/shelters.ts";
import { TIPS, tipFor } from "./lib/tips.ts";
import { countPassed, distanceScale, nextIndex, positionLabel } from "./lib/walk.ts";

// ---- 起動時の設定 ----
const params = new URLSearchParams(location.search);
/** ?demo=1: 外部の API（Overpass・ルーティング）に送らず、同梱のサンプルだけで動かす */
const DEMO = params.get("demo") === "1";
/** ?tiles=off: 地図タイルを読まない（スクリーンショットや通信できない環境の確認用） */
const NO_TILES = params.get("tiles") === "off";
const BASE = import.meta.env.BASE_URL;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} がありません`);
  return el as T;
};

// ---- 端末の中だけに覚える設定（なくても動く） ----
const store = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(`shuden-walk:${key}`);
    } catch {
      return null;
    }
  },
  set(key: string, value: string) {
    try {
      localStorage.setItem(`shuden-walk:${key}`, value);
    } catch {
      // 保存できなくても画面は動く
    }
  },
};
const sessionKv = (() => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
})();

// ---- 状態 ----
interface State {
  from?: LonLat;
  to?: LonLat;
  fromName?: string;
  toName?: string;
  placing: "from" | "to";
  mode: "straight" | "walk";
  walkRoute?: WalkRoute;
  walkRouteKey?: string;
  walked: number;
  pace: PaceId;
  weight: number;
  buffer: number;
  hazard: HazardFilter;
  shelters: ShelterFeature[];
  shelterMeta?: ShelterCollection["meta"];
  checkpoints: Along<ShelterFeature>[];
  pois: Poi[];
  poiCenter?: LonLat;
  poiSource?: "osm" | "sample";
  visibleCats: Set<PoiCategory>;
  unlocked: Set<string>;
}

const savedPace = store.get("pace");
const state: State = {
  placing: "from",
  mode: "straight",
  walked: 0,
  pace: savedPace === "slow" || savedPace === "brisk" ? savedPace : "normal",
  weight: Number(store.get("weight")) || 60,
  buffer: 300,
  hazard: "earthquake",
  shelters: [],
  checkpoints: [],
  pois: [],
  visibleCats: new Set<PoiCategory>(["toilet", "store24", "rest"]),
  unlocked: new Set(),
};

// ---- 地図 ----
const map = L.map("map", { zoomControl: false, preferCanvas: true, attributionControl: true }).setView(
  [35.6905, 139.71],
  12,
);
L.control.zoom({ position: "topright" }).addTo(map);
map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
map.attributionControl.addAttribution(
  '避難所: <a href="https://www.gsi.go.jp/bousaichiri/hinanbasho.html" target="_blank" rel="noopener">国土地理院</a>のデータを加工して作成',
);

/** 帰属表示を、出しているあいだだけ付ける（同じものを二重に足さない） */
const attributionOn = new Set<string>();
function setAttribution(text: string, on: boolean) {
  if (on && !attributionOn.has(text)) {
    map.attributionControl.addAttribution(text);
    attributionOn.add(text);
  } else if (!on && attributionOn.has(text)) {
    map.attributionControl.removeAttribution(text);
    attributionOn.delete(text);
  }
}
/** OSM 由来のデータ（周辺の場所・徒歩ルート）を出しているあいだは、タイルを切り替えても OSM の帰属表示を出す */
function syncOsmAttribution() {
  setAttribution(OSM_ATTRIBUTION, state.pois.length > 0 || isWalkRoute());
  setAttribution(ROUTER_ATTRIBUTION, isWalkRoute());
}

const makeTiles = (t: typeof PRIMARY_TILE) =>
  L.tileLayer(t.url, { attribution: t.attribution, maxZoom: t.maxZoom, crossOrigin: false });
if (!NO_TILES) {
  const primary = makeTiles(PRIMARY_TILE).addTo(map);
  const secondary = makeTiles(SECONDARY_TILE);
  L.control
    .layers({ [PRIMARY_TILE.label]: primary, [SECONDARY_TILE.label]: secondary }, undefined, { position: "topright" })
    .addTo(map);
} else {
  map.getContainer().classList.add("no-tiles");
  map.attributionControl.addAttribution("地図タイルなし（確認用の表示）");
}
// 夜の配色（タイルを CSS で暗くするだけ。タイル自体は加工しない）
const nightControl = new L.Control({ position: "topright" });
nightControl.onAdd = () => {
  const btn = L.DomUtil.create("button", "map-btn night-toggle");
  btn.type = "button";
  btn.textContent = "夜の地図";
  btn.setAttribute("aria-pressed", "true");
  L.DomEvent.disableClickPropagation(btn);
  btn.addEventListener("click", () => {
    const on = map.getContainer().classList.toggle("night");
    btn.setAttribute("aria-pressed", String(on));
    store.set("night", on ? "1" : "0");
  });
  if (store.get("night") === "0") btn.setAttribute("aria-pressed", "false");
  return btn;
};
nightControl.addTo(map);
if (store.get("night") !== "0") map.getContainer().classList.add("night");

// 凡例（左上。右下の帰属表示と重ならないように）
const legend = new L.Control({ position: "topleft" });
legend.onAdd = () => {
  // 狭い画面では閉じておき、地図を隠さない
  const div = L.DomUtil.create("details", "map-legend");
  div.open = window.innerWidth > 860;
  div.innerHTML = `<summary>凡例</summary><div class="lg-body">
    <span><i class="lg-dot lg-em"></i>指定緊急避難場所</span><span><i class="lg-dot lg-ev"></i>指定避難所のみ</span>
    <span class="lg-note">点は拡大すると表示</span><span><span class="cp cp-sm">1</span>チェックポイント（緊急避難場所）</span>
    <span><span class="cp cp-sm cp-ev">1</span>（避難所のみ）</span></div>`;
  L.DomEvent.disableClickPropagation(div);
  return div;
};
legend.addTo(map);

const shelterLayer = L.layerGroup();
/** すべての避難所の点は、ある程度拡大したときだけ出す（広域では点が重なって経路が見えなくなる） */
const SHELTER_MIN_ZOOM = 13;
const syncShelterLayer = () => {
  if (map.getZoom() >= SHELTER_MIN_ZOOM) shelterLayer.addTo(map);
  else shelterLayer.remove();
};
map.on("zoomend", syncShelterLayer);
const routeLayer = L.layerGroup().addTo(map);
const cpLayer = L.layerGroup().addTo(map);
const poiLayer = L.layerGroup().addTo(map);
const renderer = L.canvas({ padding: 0.3 });
/** 経路と探した範囲は SVG で描き、CSS（光る線・破線）を効かせる */
const svgRenderer = L.svg({ padding: 0.3 });

const ll = (p: LonLat) => L.latLng(p[1], p[0]);
const lonlat = (p: L.LatLng): LonLat => [Number(p.lng.toFixed(6)), Number(p.lat.toFixed(6))];

const pinIcon = (text: string, cls: string) =>
  L.divIcon({
    className: "",
    html: `<span class="pin ${cls}">${text}</span>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });

const fromMarker = L.marker([0, 0], {
  icon: pinIcon("出", "pin-from"),
  draggable: true,
  keyboard: true,
  title: "出発地",
  zIndexOffset: 1000,
});
const toMarker = L.marker([0, 0], {
  icon: pinIcon("着", "pin-to"),
  draggable: true,
  keyboard: true,
  title: "目的地",
  zIndexOffset: 1000,
});
const hereMarker = L.marker([0, 0], {
  icon: L.divIcon({
    className: "",
    html: '<span class="here"><span></span></span>',
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  }),
  interactive: false,
  keyboard: false,
});
fromMarker.on("dragend", () => setPoint("from", lonlat(fromMarker.getLatLng())));
toMarker.on("dragend", () => setPoint("to", lonlat(toMarker.getLatLng())));

map.on("click", (e: L.LeafletMouseEvent) => {
  const p = lonlat(e.latlng);
  setPoint(state.placing, p);
});

// ---- 表示の補助 ----
let toastTimer = 0;
function toast(message: string) {
  const el = $("toast");
  el.textContent = message;
  el.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    el.hidden = true;
  }, 3200);
}

function shelterKindsHtml(f: ShelterFeature): string {
  const k = f.properties.kinds;
  return [
    k.includes("emergency") ? '<span class="chip chip-em">指定緊急避難場所</span>' : "",
    k.includes("evacuation") ? '<span class="chip chip-ev">指定避難所</span>' : "",
  ].join("");
}

function hazardsText(f: ShelterFeature): string {
  return f.properties.hazards.map((h) => HAZARD_LABELS[h]).join("・");
}

/** 備考・受入対象者・位置のずれなど、施設ごとの注意（なければ空） */
function cautionsHtml(f: ShelterFeature): string {
  const p = f.properties;
  const out: string[] = [];
  for (const r of p.remarks) out.push(`<p class="pop-warn">備考: ${escapeHtml(r)}</p>`);
  if (p.accept) {
    out.push(`<p class="pop-warn">受入対象者: ${escapeHtml(p.accept)}（だれでも受け入れる施設とは限りません）</p>`);
  }
  if (p.conflictM) {
    out.push(
      `<p class="pop-warn">国土地理院の 2 つのデータで、この施設の位置が約 ${formatDistance(p.conflictM)} ちがいます。この印の位置が正しいとは限りません。</p>`,
    );
  }
  return out.join("");
}

function shelterPopup(f: ShelterFeature, extra = ""): string {
  const p = f.properties;
  const hazards = hazardsText(f);
  const evacOnly = !p.kinds.includes("emergency");
  const sample = state.shelterMeta?.source === "sample" ? '<p class="pop-warn">架空のサンプルです</p>' : "";
  return `<div class="pop">
    <p class="pop-title">${escapeHtml(p.name)}</p>
    <p>${shelterKindsHtml(f)}</p>
    ${hazards ? `<p class="pop-sub">対象の災害: ${escapeHtml(hazards)}</p>` : ""}
    ${evacOnly ? '<p class="pop-sub">指定避難所は、災害の危険がなくなるまでの一時的な避難施設です。災害発生時には、指定避難所ではなく、その災害に対応している指定緊急避難場所へ避難してください（国土地理院）。</p>' : ""}
    ${p.address ? `<p class="pop-sub">${escapeHtml(p.address)}</p>` : ""}
    ${cautionsHtml(f)}
    ${extra}
    ${sample}
    <p class="pop-note">最新の状況は区市町村に確かめてください</p>
  </div>`;
}

// ---- 経路と計算 ----
/** いまの経路が、取得した徒歩ルートか（出発地・目的地を動かしたら直線に戻る） */
function isWalkRoute(): boolean {
  return state.mode === "walk" && Boolean(state.walkRoute) && state.walkRouteKey === routeKey();
}

function currentLine(): LonLat[] | null {
  if (!state.from || !state.to) return null;
  if (isWalkRoute() && state.walkRoute) return state.walkRoute.line;
  return [state.from, state.to];
}

/** 画面に出す道のり。直線のときは仮の係数をかけた目安 */
function currentDistance(line: LonLat[]): number {
  return lineLength(line) * distanceScale(isWalkRoute());
}

const routeKey = () => (state.from && state.to ? `${state.from.join(",")};${state.to.join(",")}` : "");

function setPoint(which: "from" | "to", p: LonLat, name?: string) {
  if (which === "from") {
    state.from = p;
    state.fromName = name;
  } else {
    state.to = p;
    state.toName = name;
  }
  // 出発地を置いたら次は目的地。両方そろったあとのタップは目的地を動かす
  state.placing = which === "from" || state.from ? "to" : "from";
  state.walked = 0;
  state.unlocked.clear();
  if (state.mode === "walk") state.mode = "straight";
  syncOsmAttribution();
  history.replaceState(null, "", `${location.pathname}${location.search}${formatHash(state)}`);
  update({ fit: Boolean(state.from && state.to) });
}

function update(opts: { fit?: boolean } = {}) {
  renderPoints();
  const line = currentLine();
  routeLayer.clearLayers();
  cpLayer.clearLayers();
  if (state.from) fromMarker.setLatLng(ll(state.from)).addTo(map);
  if (state.to) toMarker.setLatLng(ll(state.to)).addTo(map);

  if (!line) {
    hereMarker.remove();
    state.checkpoints = [];
    $("mission-empty").hidden = false;
    $("mission-body").hidden = true;
    $("walk-empty").hidden = false;
    $("walk-body").hidden = true;
    $("cp-warnings").replaceChildren();
    renderCheckpoints();
    return;
  }

  const isWalk = isWalkRoute();
  L.polyline(
    line.map((p) => ll(p)),
    { renderer: svgRenderer, className: isWalk ? "route route-walk" : "route route-straight", interactive: false },
  ).addTo(routeLayer);

  // チェックポイント（選んだ災害に対応した指定緊急避難場所。受入対象者の指定・位置のずれがある施設は外す）
  const { usable, excluded } = selectCandidates(state.shelters, state.hazard);
  const candidates = alongRoute(usable, (f) => f.geometry.coordinates, line, state.buffer);
  const excludedNear = alongRoute(excluded, (x) => x.feature.geometry.coordinates, line, state.buffer);
  const lineLen = lineLength(line);
  const k = scale(line);
  // 1 km に 1 つ程度、多くても 10 か所（地図が番号で埋まらないように）
  const spacing = Math.max(1000, lineLen / 10);
  state.checkpoints = pickCheckpoints(candidates, spacing, 10);
  state.checkpoints.forEach((c, i) => {
    const evacOnly = !c.item.properties.kinds.includes("emergency");
    L.marker(ll(c.item.geometry.coordinates), {
      icon: L.divIcon({
        className: "",
        html: `<span class="cp${evacOnly ? " cp-ev" : ""}">${i + 1}</span>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13],
      }),
      title: `チェックポイント ${i + 1}: ${c.item.properties.name}（${hazardsText(c.item) ? `対象の災害: ${hazardsText(c.item)}` : "指定避難所のみ"}）`,
      zIndexOffset: 500,
    })
      .bindPopup(
        shelterPopup(
          c.item,
          `<p class="pop-sub">チェックポイント ${i + 1}・${positionLabel(c.along, lineLen, k, formatDistance)}・経路から ${formatDistance(c.offset)}</p>`,
        ),
      )
      .addTo(cpLayer);
  });
  const what =
    state.hazard === "all"
      ? "避難場所・避難所"
      : `「${HAZARD_LABELS[state.hazard as Hazard]}」に対応した指定緊急避難場所`;
  $("cp-summary").textContent =
    candidates.length === 0
      ? `経路から ${formatDistance(state.buffer)} 以内に、${what}はデータ上ありませんでした。範囲を広げるか、ほかの災害を選んでみてください。`
      : `経路から ${formatDistance(state.buffer)} 以内の${what} ${candidates.length} か所から、間隔が空くように ${state.checkpoints.length} か所を選びました。${
          excludedNear.length > 0
            ? `受入対象者の指定がある施設や、位置が資料によってずれている施設 ${excludedNear.length} か所は外しています。`
            : ""
        }`;
  renderWarnings(line, candidates);
  renderCheckpoints();
  renderMission(line);
  renderWalk(line);
  if (opts.fit) {
    // 狭い画面では余白を小さくして、1 段階大きく見せる
    // 右側の操作ボタンにピンが隠れないよう、右だけ余白を広くとる
    const narrow = map.getSize().x < 500;
    map.fitBounds(L.latLngBounds(line.map((p) => ll(p))), {
      paddingTopLeft: narrow ? [16, 16] : [48, 48],
      paddingBottomRight: narrow ? [64, 16] : [96, 48],
      maxZoom: 15,
    });
  }
}

/** 直線のときは道のりの目安に合わせて、経路上の距離を伸ばして見せる */
function scale(_line: LonLat[]): number {
  return distanceScale(isWalkRoute());
}

/** データが無い区・候補が続けて無い区間を、一覧の上に知らせる */
function renderWarnings(line: LonLat[], candidates: Along<ShelterFeature>[]) {
  const box = $("cp-warnings");
  box.replaceChildren();
  const add = (text: string) => {
    const p = document.createElement("p");
    p.className = "warn";
    p.textContent = text;
    box.append(p);
  };
  const nearby = alongRoute(state.shelters, (f) => f.geometry.coordinates, line, 1000).map((a) => a.item);
  const missing = missingAlongRoute(nearby, state.shelterMeta);
  if (missing.length > 0) {
    add(
      `${missing.join("・")}は、国土地理院で指定緊急避難場所のデータが公開されていないため、この地図には指定緊急避難場所が出ません（指定避難所だけ）。区のホームページなどで確かめてください。`,
    );
  }
  const k = scale(line);
  const lineLen = lineLength(line);
  const gaps = findGaps(candidates, lineLen, 2000);
  for (const g of gaps) {
    add(
      `出発から ${formatDistance(g.from * k)}〜${formatDistance(g.to * k)} の区間には、条件に合う指定緊急避難場所がデータ上ありません（データの対象外の地域・未掲載・非公開の場合があります）。`,
    );
  }
}

function renderPoints() {
  const name = (p: LonLat | undefined, n: string | undefined) =>
    p ? (n ?? `${p[1].toFixed(4)}, ${p[0].toFixed(4)}`) : "未設定";
  $("from-text").textContent = name(state.from, state.fromName);
  $("to-text").textContent = name(state.to, state.toName);
  for (const btn of document.querySelectorAll<HTMLButtonElement>("[data-place]")) {
    btn.classList.toggle("active", btn.dataset.place === state.placing);
  }
  $("place-hint").textContent =
    state.placing === "from"
      ? "地図をタップすると「出発地」を置きます。ピンはドラッグで動かせます。"
      : "地図をタップすると「目的地」を置きます。ピンはドラッグで動かせます。";
}

function renderMission(line: LonLat[]) {
  const dist = currentDistance(line);
  const pace = PACES[state.pace];
  const e = estimate(dist, pace, state.weight);
  const band = distanceBand(dist);
  $("mission-empty").hidden = true;
  $("mission-body").hidden = false;
  $("band-title").textContent = band.title;
  $("band-title").dataset.band = band.id;
  const isWalk = isWalkRoute();
  $("dist-label").textContent = isWalk ? "徒歩ルートの道のり" : "道のりの目安";
  $("stat-dist").textContent = formatDistance(dist);
  $("stat-time").textContent = formatDuration(e.totalMinutes);
  $("stat-kcal").textContent = formatKcal(e.kcal);
  const straight = state.from && state.to ? haversine(state.from, state.to) : 0;
  $("stat-sub").textContent = isWalk
    ? `直線距離は ${formatDistance(straight)}。歩くだけで ${formatDuration(e.walkMinutes)}。カロリーは安静時の分も含み、おにぎり約 ${riceballs(e.kcal)} 個ぶん。`
    : `直線距離 ${formatDistance(straight)} × ${DETOUR_FACTOR}（道の曲がりを見込んだ仮の係数）。歩くだけで ${formatDuration(e.walkMinutes)}。カロリーは安静時の分も含み、おにぎり約 ${riceballs(e.kcal)} 個ぶん。`;
  ($("meter-fill") as HTMLElement).style.width = `${Math.min(100, (dist / 30_000) * 100)}%`;
  $("meter-fill").dataset.band = band.id;
  $("band-message").textContent = band.message;
  for (const btn of document.querySelectorAll<HTMLButtonElement>("[data-mode]")) {
    btn.setAttribute("aria-pressed", String(btn.dataset.mode === (isWalk ? "walk" : "straight")));
  }
}

function renderWalk(line: LonLat[]) {
  const total = currentDistance(line);
  const k = scale(line);
  const range = $("walked") as HTMLInputElement;
  range.max = String(Math.round(total));
  range.step = String(Math.max(10, Math.round(total / 400)));
  state.walked = Math.min(state.walked, total);
  range.value = String(Math.round(state.walked));
  $("walk-empty").hidden = true;
  $("walk-body").hidden = false;

  const pr = progress(total, state.walked, PACES[state.pace], state.weight);
  $("walked-out").textContent =
    `${formatDistance(pr.walkedM)}（${formatDuration(pr.minutes)}・${formatKcal(pr.kcal)}）`;
  const here = pointAlong(line, state.walked / k);
  hereMarker.setLatLng(ll(here)).addTo(map);

  // 通過したチェックポイントの防災メモを開く（比べるのはどちらも画面に出す道のり）
  const at = state.checkpoints.map((c) => c.along * k);
  const passedCount = countPassed(at, state.walked);
  let opened = false;
  for (let i = 0; i < passedCount; i++) {
    const tip = tipFor(i);
    if (!state.unlocked.has(tip.id)) opened = true;
    state.unlocked.add(tip.id);
  }
  $("cp-count").textContent = `通過 ${passedCount} / ${state.checkpoints.length}`;
  const ni = nextIndex(at, state.walked);
  const next = ni >= 0 ? state.checkpoints[ni] : undefined;
  $("next-cp").textContent = next
    ? `次は「${next.item.properties.name}」まで ${formatDistance(Math.max(0, at[ni] - state.walked))}`
    : pr.remainingM > 0
      ? `ゴールまで ${formatDistance(pr.remainingM)}`
      : "ゴール！ おつかれさまでした。";

  const lastIndex = passedCount - 1;
  const tipEl = $("tip");
  if (lastIndex >= 0) {
    const tip = tipFor(lastIndex);
    tipEl.hidden = false;
    $("tip-kicker").textContent = `チェックポイント ${lastIndex + 1} で開いた防災メモ`;
    $("tip-title").textContent = tip.title;
    $("tip-body").textContent = tip.body;
    const a = $("tip-source") as HTMLAnchorElement;
    a.textContent = tip.source.label;
    a.href = tip.source.url;
    if (opened) {
      tipEl.classList.remove("pop-in");
      void tipEl.offsetWidth;
      tipEl.classList.add("pop-in");
    }
  } else {
    tipEl.hidden = true;
  }
  renderMemo();
}

function renderCheckpoints() {
  const list = $("cp-list");
  list.replaceChildren();
  const line = currentLine();
  if (!line) {
    $("cp-summary").textContent = "経路ができると、経路の近くの避難所をチェックポイントとして並べます。";
    return;
  }
  const k = scale(line);
  const lineLen = lineLength(line);
  state.checkpoints.forEach((c, i) => {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cp-item";
    const p = c.item.properties;
    const evacOnly = !p.kinds.includes("emergency");
    const hazards = hazardsText(c.item);
    const remarks = p.remarks.map((r) => `<span class="cp-warn">備考: ${escapeHtml(r)}</span>`).join("");
    btn.innerHTML = `<span class="cp${evacOnly ? " cp-ev" : ""}">${i + 1}</span>
      <span class="cp-main"><span class="cp-name">${escapeHtml(p.name)}</span>
      <span class="cp-meta">${shelterKindsHtml(c.item)}<span>${positionLabel(c.along, lineLen, k, formatDistance)}・経路から ${formatDistance(c.offset)}</span></span>
      <span class="cp-hazards">${hazards ? `対象の災害: ${escapeHtml(hazards)}` : "指定避難所のみ（災害発生時に避難する場所ではありません）"}</span>
      ${remarks}</span>`;
    btn.addEventListener("click", () => {
      map.setView(ll(c.item.geometry.coordinates), Math.max(map.getZoom(), 15));
      let n = 0;
      cpLayer.eachLayer((layer) => {
        if (n++ === i) (layer as L.Marker).openPopup();
      });
    });
    li.append(btn);
    list.append(li);
  });
}

function renderMemo() {
  const list = $("memo-list");
  list.replaceChildren();
  for (const tip of TIPS) {
    const li = document.createElement("li");
    const open = state.unlocked.has(tip.id);
    li.className = open ? "memo open" : "memo";
    if (open) {
      li.innerHTML = `<details><summary>${escapeHtml(tip.title)}</summary><p>${escapeHtml(tip.body)}</p>
        <p class="tip-source">出典: <a href="${escapeHtml(tip.source.url)}" target="_blank" rel="noopener">${escapeHtml(tip.source.label)}</a></p></details>`;
    } else {
      li.innerHTML = '<span class="memo-locked">？？？ — チェックポイントを通ると開きます</span>';
    }
    list.append(li);
  }
  $("memo-count").textContent = `${state.unlocked.size} / ${TIPS.length}`;
}

// ---- 徒歩ルート（試用） ----
const persistedTime = (key: string) => ({ get: () => store.get(key), set: (v: string) => store.set(key, v) });
// 間隔の制限は端末に覚え、ページを開き直しても効くようにする
const routerGate = new RateGate(ROUTER_INTERVAL_MS, undefined, persistedTime("router-last"));
async function tryWalkRoute() {
  const status = $("route-status");
  if (!state.from || !state.to) return;
  if (state.walkRoute && state.walkRouteKey === routeKey()) {
    state.mode = "walk";
    update();
    return;
  }
  if (DEMO) {
    status.textContent = "デモ表示では外部のルーティングに問い合わせません。直線の目安を出しています。";
    return;
  }
  const straight = haversine(state.from, state.to);
  if (straight > 40_000) {
    status.textContent = "40 km を超える経路は、公開サーバーへの負担を考えて問い合わせません。";
    return;
  }
  const wait = routerGate.take();
  if (wait > 0) {
    status.textContent = `続けて問い合わせないよう、${Math.ceil(wait / 1000)} 秒ほど待ってから押してください。`;
    return;
  }
  status.textContent = `${ROUTER_LABEL} に問い合わせ中…`;
  try {
    const res = await fetch(buildRouteUrl(ROUTER_URL, state.from, state.to), { signal: AbortSignal.timeout(15_000) });
    const route = res.ok ? parseRoute(await res.json()) : null;
    if (!route) throw new Error(`応答を使えませんでした（${res.status}）`);
    state.walkRoute = route;
    state.walkRouteKey = routeKey();
    state.mode = "walk";
    state.walked = 0;
    state.unlocked.clear();
    syncOsmAttribution();
    status.textContent = `${ROUTER_LABEL}（試用）の徒歩ルートです。夜道の明るさや安全までは考えていません。`;
    update({ fit: true });
  } catch (error) {
    state.mode = "straight";
    syncOsmAttribution();
    status.textContent = `徒歩ルートを取れませんでした（${error instanceof Error ? error.message : "不明なエラー"}）。直線の目安と、経路ぞいの避難所を出しています。`;
    update();
  }
}

// ---- 周辺を探す（Overpass） ----
const overpassGate = new RateGate(OVERPASS_INTERVAL_MS, undefined, persistedTime("overpass-last"));
// 取得した結果はタブを閉じるまで（最長 1 時間）覚え、同じ場所を問い合わせ直さない
const poiCache = new PoiCache(sessionKv);
let samplePois: Poi[] | null = null;

async function loadSamplePois(): Promise<Poi[]> {
  if (samplePois) return samplePois;
  try {
    const res = await fetch(`${BASE}data/sample-pois.json`);
    samplePois = parseOverpass(await res.json(), { sample: true });
  } catch {
    samplePois = [];
  }
  return samplePois;
}

function searchCenter(): LonLat {
  const line = currentLine();
  if (line) return pointAlong(line, state.walked / scale(line));
  return lonlat(map.getCenter());
}

async function searchNearby() {
  const status = $("poi-status");
  const radius = Number(($("radius") as HTMLSelectElement).value) || 600;
  const center = searchCenter();
  const key = cacheKey(center, radius);
  const cached = poiCache.get(key);
  if (cached) {
    showPois(cached, center, radius, "osm");
    status.textContent = "さっき取得した OpenStreetMap のデータを表示しています。";
    return;
  }
  const fail = (reason: string) => {
    state.pois = [];
    state.poiCenter = undefined;
    searchCircle?.remove();
    searchCircle = null;
    renderPois();
    syncOsmAttribution();
    status.textContent = `${reason}しばらくしてからもう一度押してください。`;
  };
  const useSample = async (reason: string) => {
    const all = await loadSamplePois();
    const within = all.filter((p) => haversine(center, p.point) <= radius);
    showPois(within, center, radius, "sample");
    status.textContent =
      within.length > 0
        ? `${reason}同梱の架空のサンプルを表示しています（実在の場所ではありません）。`
        : `${reason}同梱のサンプルは「千代田区 → 杉並区」の例の帰り道ぞいにしかありません。`;
    $("sample-badge").hidden = false;
  };
  if (DEMO) {
    await useSample("デモ表示なので、");
    return;
  }
  const wait = overpassGate.take();
  if (wait > 0) {
    status.textContent = `公開サーバーに負担をかけないよう、あと ${Math.ceil(wait / 1000)} 秒待ってから押してください。`;
    return;
  }
  status.textContent = "OpenStreetMap（Overpass API）に問い合わせ中…";
  try {
    const res = await fetch(OVERPASS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `data=${encodeURIComponent(buildQuery(center, radius))}`,
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) throw new Error(`${res.status}`);
    const pois = parseOverpass(await res.json(), { center });
    poiCache.set(key, pois);
    showPois(pois, center, radius, "osm");
    status.textContent = `OpenStreetMap から ${pois.length} 件見つかりました（${new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })} 取得）。`;
  } catch (error) {
    const reason = `OpenStreetMap に問い合わせできませんでした（${error instanceof Error ? error.message : "不明"}）。`;
    // 架空のサンプルに切り替えるのはデモのときだけ（本番の地図に架空の場所を出さない）
    if (poiFallback(DEMO) === "sample") await useSample(reason);
    else fail(reason);
  }
}

let searchCircle: L.Circle | null = null;
function showPois(pois: Poi[], center: LonLat, radius: number, source: "osm" | "sample") {
  state.pois = pois;
  state.poiCenter = center;
  state.poiSource = source;
  searchCircle?.remove();
  searchCircle = L.circle(ll(center), {
    renderer: svgRenderer,
    radius,
    className: "search-circle",
    interactive: false,
  }).addTo(map);
  renderPois();
  syncOsmAttribution();
  // 探した範囲が画面から外れているときだけ動かす
  if (!map.getBounds().contains(searchCircle.getBounds()))
    map.fitBounds(searchCircle.getBounds(), { padding: [24, 24] });
}

const POI_GLYPH: Record<PoiCategory, string> = { toilet: "WC", store24: "24", rest: "休" };

function renderPois() {
  poiLayer.clearLayers();
  const list = $("poi-list");
  list.replaceChildren();
  if (!state.poiCenter) return;
  const sorted = sortByDistance(
    state.pois.filter((p) => state.visibleCats.has(p.category)),
    state.poiCenter,
  );
  for (const p of sorted) {
    const cls = `poi-dot poi-${p.category}${p.sample ? " poi-sample" : ""}`;
    const link = p.osmUrl
      ? `<p class="pop-sub"><a href="${escapeHtml(p.osmUrl)}" target="_blank" rel="noopener">OpenStreetMap で見る・直す</a></p>`
      : '<p class="pop-warn">架空のサンプルです</p>';
    L.marker(ll(p.point), {
      icon: L.divIcon({
        className: "",
        html: `<span class="${cls}">${POI_GLYPH[p.category]}</span>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      }),
      title: `${POI_LABELS[p.category]}: ${p.name}`,
    })
      .bindPopup(
        `<div class="pop"><p class="pop-title">${escapeHtml(p.name)}</p><p class="pop-sub">${POI_LABELS[p.category]}${p.detail ? ` / ${escapeHtml(p.detail)}` : ""}</p>${link}</div>`,
      )
      .addTo(poiLayer);
  }
  const counts = (["toilet", "store24", "rest"] as const).map(
    (c) => `${POI_LABELS[c]} ${state.pois.filter((p) => p.category === c).length}`,
  );
  const head = document.createElement("li");
  head.className = "poi-head";
  head.textContent =
    state.pois.length === 0 ? "この範囲では見つかりませんでした。" : `${counts.join("・")}（近い順に最大 8 件）`;
  list.append(head);
  for (const p of sorted.slice(0, 8)) {
    const li = document.createElement("li");
    li.innerHTML = `<span class="poi-dot poi-${p.category}${p.sample ? " poi-sample" : ""}">${POI_GLYPH[p.category]}</span>
      <span class="poi-name">${escapeHtml(p.name)}</span><span class="poi-dist">${formatDistance(p.distance)}</span>`;
    list.append(li);
  }
}

// ---- 避難所データの読み込み ----
async function loadShelters() {
  const tryLoad = async (file: string) => {
    const res = await fetch(`${BASE}data/${file}`);
    if (!res.ok) throw new Error(String(res.status));
    return parseShelterCollection(await res.json());
  };
  const files = DEMO && params.get("shelters") === "sample" ? ["shelters-sample.geojson"] : shelterFiles(DEMO);
  let collection: ShelterCollection | null = null;
  for (const file of files) {
    try {
      const c = await tryLoad(file);
      if (acceptShelters(c, DEMO)) {
        collection = c;
        break;
      }
    } catch {
      // 次のファイルを試す（本番では次は無い）
    }
  }
  if (!collection) {
    // 本番では架空のサンプルに切り替えず、何も描かずに知らせる
    const err = $("data-error");
    err.textContent =
      "避難所のデータを読み込めませんでした。地図に避難場所は出ていません。ページを読み込み直すか、自治体の避難場所の情報を確かめてください。";
    err.hidden = false;
    renderAbout();
    return;
  }
  state.shelters = collection.features;
  state.shelterMeta = collection.meta;
  if (collection.meta.source === "sample") $("sample-badge").hidden = false;
  for (const f of collection.features) {
    L.circleMarker(ll(f.geometry.coordinates), {
      renderer,
      radius: 3.5,
      className: "shelter-dot",
      color: f.properties.kinds.includes("emergency") ? "#38d39f" : "#7cc6ff",
      weight: 1,
      fillOpacity: 0.55,
      opacity: 0.8,
    })
      .bindPopup(() => shelterPopup(f))
      .addTo(shelterLayer);
  }
  syncShelterLayer();
  renderAbout();
}

function renderAbout() {
  const m = state.shelterMeta;
  const areas = m?.municipalities ?? [];
  const partial = areas.filter((a) => a.note);
  const updated = areas
    .map((a) => a.updated)
    .filter(Boolean)
    .sort();
  $("about").innerHTML = `
    <p><strong>避難場所・避難所</strong>: ${
      m?.source === "gsi"
        ? `${escapeHtml(m.attribution)}。対象は${escapeHtml(m.region)}（${state.shelters.length.toLocaleString()} か所、取り込み ${escapeHtml(m.generatedAt)}、国土地理院側の更新日 ${escapeHtml(updated[0] ?? "?")}〜${escapeHtml(updated[updated.length - 1] ?? "?")}）。`
        : "架空のサンプルを表示しています（実在の施設ではありません）。"
    }</p>
    ${partial.length > 0 ? `<p class="sub">${partial.map((a) => `${escapeHtml(a.name)}: ${escapeHtml(a.note ?? "")}`).join("、")}</p>` : ""}
    <ol class="notice">
      <li>このデータは、市町村長が指定した指定緊急避難場所・指定避難所を各市町村が登録したものです。<strong>最新でない場合や未掲載の場合があるため、最新かつ詳細の状況は必ず当該の市町村に確かめてください。</strong></li>
      <li>「指定緊急避難場所」と「指定避難所」はちがいます。指定緊急避難場所は災害の種類ごとに指定されています（地図のポップアップに対象の災害を表示）。</li>
      <li>データは随時更新されます。この地図は取り込んだ時点のもので、印刷やスクリーンショットで使うときも古くなることに注意してください。</li>
    </ol>
    <p class="sub">受入対象者の指定がある施設（${state.shelters.filter((f) => f.properties.accept).length} か所）と、国土地理院の 2 つのデータで位置が 100 m 以上ずれている施設（${state.shelters.filter((f) => f.properties.conflictM).length} か所）は、チェックポイントの候補から外しています（地図の点とポップアップには、備考などと一緒に出します）。</p>
    <p><strong>トイレ・24 時間の店・休める場所</strong>: <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>（ODbL 1.0）。Overpass API で、押したときだけ取得します。</p>
    <p><strong>地図</strong>: ${PRIMARY_TILE.label}${NO_TILES ? "（いまは読み込んでいません）" : ""}。右上で${SECONDARY_TILE.label}に切り替えられます。</p>
    <p><strong>徒歩ルート（試用）</strong>: ${escapeHtml(ROUTER_LABEL)}。公開のデモサーバーで、稼働の保証はありません。</p>
    <p><strong>カロリー</strong>: メッツ × 体重 × 時間 の簡易式で、安静時の分も含みます（歩行のメッツは<a href="https://www.tyojyu.or.jp/net/kenkou-tyoju/undou-kiso/undou-energy.html" target="_blank" rel="noopener">健康長寿ネット</a>の値）。おにぎりは 1 個 180 kcal とした仮の換算です。</p>
    <p class="note">このアプリは道や場所の安全を保証しません。夜道は明るく人通りのある道を選び、災害時は自治体の情報に従ってください。終電の時刻は扱っていません。</p>`;
}

// ---- 入力 ----
const presetSelect = $("preset") as HTMLSelectElement;
for (const p of PRESETS) presetSelect.add(new Option(p.label, p.id));
presetSelect.addEventListener("change", () => {
  const p = PRESETS.find((x) => x.id === presetSelect.value);
  if (!p) return;
  state.from = p.from.point;
  state.fromName = p.from.name;
  setPoint("to", p.to.point, p.to.name);
});

for (const btn of document.querySelectorAll<HTMLButtonElement>("[data-place]")) {
  btn.addEventListener("click", () => {
    state.placing = btn.dataset.place === "to" ? "to" : "from";
    renderPoints();
    toast(
      state.placing === "from" ? "地図をタップして出発地を置いてください" : "地図をタップして目的地を置いてください",
    );
  });
}

$("locate").addEventListener("click", () => {
  if (!("geolocation" in navigator)) {
    toast("この端末では現在地を使えません");
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (pos) =>
      setPoint("from", [Number(pos.coords.longitude.toFixed(6)), Number(pos.coords.latitude.toFixed(6))], "現在地"),
    () => toast("現在地を取得できませんでした（位置情報の許可を確かめてください）"),
    { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
  );
});

for (const btn of document.querySelectorAll<HTMLButtonElement>("[data-mode]")) {
  btn.addEventListener("click", () => {
    if (btn.dataset.mode === "walk") void tryWalkRoute();
    else {
      state.mode = "straight";
      $("route-status").textContent = "";
      update();
    }
  });
}

const paceSelect = $("pace") as HTMLSelectElement;
paceSelect.value = state.pace;
paceSelect.addEventListener("change", () => {
  state.pace = paceSelect.value as PaceId;
  store.set("pace", state.pace);
  update();
});
const weightInput = $("weight") as HTMLInputElement;
weightInput.value = String(state.weight);
weightInput.addEventListener("change", () => {
  const w = Math.round(Number(weightInput.value));
  state.weight = Number.isFinite(w) && w >= 20 && w <= 200 ? w : 60;
  weightInput.value = String(state.weight);
  store.set("weight", String(state.weight));
  update();
});

($("walked") as HTMLInputElement).addEventListener("input", (e) => {
  state.walked = Number((e.target as HTMLInputElement).value) || 0;
  const line = currentLine();
  if (line) renderWalk(line);
});

($("buffer") as HTMLSelectElement).addEventListener("change", (e) => {
  state.buffer = Number((e.target as HTMLSelectElement).value) || 300;
  update();
});
($("hazard") as HTMLSelectElement).addEventListener("change", (e) => {
  const v = (e.target as HTMLSelectElement).value;
  state.hazard = (v in HAZARD_LABELS || v === "all" ? v : "earthquake") as HazardFilter;
  update();
});

$("search").addEventListener("click", () => void searchNearby());
for (const cb of document.querySelectorAll<HTMLInputElement>("[data-cat]")) {
  cb.addEventListener("change", () => {
    const cat = cb.dataset.cat as PoiCategory;
    if (cb.checked) state.visibleCats.add(cat);
    else state.visibleCats.delete(cat);
    renderPois();
  });
}

// ---- 起動 ----
renderMemo();
renderAbout();
await loadShelters().catch(() => {
  const err = $("data-error");
  err.textContent = "避難所のデータを読み込めませんでした。地図に避難場所は出ていません。";
  err.hidden = false;
});
const fromHash = parseHash(location.hash);
const initialPreset = PRESETS.find((p) => p.id === params.get("preset"));
if (fromHash.from && fromHash.to) {
  state.from = fromHash.from;
  setPoint("to", fromHash.to);
} else if (initialPreset) {
  presetSelect.value = initialPreset.id;
  state.from = initialPreset.from.point;
  state.fromName = initialPreset.from.name;
  setPoint("to", initialPreset.to.point, initialPreset.to.name);
} else {
  update();
}
const walkedParam = Number(params.get("walked"));
if (walkedParam > 0) {
  state.walked = walkedParam;
  const line = currentLine();
  if (line) renderWalk(line);
}
document.body.dataset.ready = "1";
