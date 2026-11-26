// 国土地理院の「指定緊急避難場所データ」「指定避難所データ」から、設定した市区町村の分だけを取り込み、
// 地図で使う軽い GeoJSON（public/data/shelters.geojson）にする。
//
// 使い方:
//   npm run data          … 国土地理院から取得して public/data/shelters.geojson を作り直す
//   npm run data:sample   … 同梱の架空のサンプル（tests/fixtures/gsi/）から public/data/shelters-sample.geojson を作る
//
// 取得できないとき（ネットワークがない・サイトが止まっている）は、今ある shelters.geojson をそのまま残す。
// まだ無ければエラーで終わる（架空のサンプルを本物のデータの場所に書き出さない。サンプルは ?demo=1 のときだけ使う）。
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { convertGsi } from "../src/lib/shelters.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const config = JSON.parse(await readFile(join(root, "scripts/shelters.config.json"), "utf8"));
const outReal = join(root, "public/data/shelters.geojson");
const outSample = join(root, "public/data/shelters-sample.geojson");

const BASE = "https://hinanmap.gsi.go.jp/hinanjocp/defaultFtpData";
const SOURCE_PAGE = "https://www.gsi.go.jp/bousaichiri/hinanbasho.html";
const ATTRIBUTION = `「指定緊急避難場所データ」「指定避難所データ」（国土地理院）${SOURCE_PAGE} をもとに加工して作成`;
// 国土地理院のサーバーに負担をかけないよう、1 件ずつ間を空けて取りに行く
const DELAY_MS = 400;
const HEADERS = { "User-Agent": "shuden-walk-data-script/0.1 (static build script; open data import)" };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url) {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}: ${url}`);
  return res.json();
}

async function fetchText(url) {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}: ${url}`);
  return res.text();
}

/**
 * 公開状況の一覧（市町村コード,名称,初回公開日,最終更新日,状態,コメント）を読む。
 * 状態はダウンロードページの作りに合わせて読む: 11 = 指定緊急避難場所のみ、12 = 指定避難所のみ、2・3・9 = 公開なし
 */
function parseHistory(csv) {
  const map = new Map();
  for (const line of csv.split(/\r?\n/)) {
    const [code, name, , updated, status, comment] = line.split(",").map((v) => v?.trim());
    if (!/^\d{5}$/.test(code ?? "")) continue;
    const none = ["2", "3", "9"].includes(status) || !updated;
    map.set(code, {
      name: name ?? "",
      updated: updated || undefined,
      emergency: !none && status !== "12",
      evacuation: !none && status !== "11",
      note: comment || undefined,
    });
  }
  return map;
}

function write(path, collection) {
  // 1 施設 1 行にして、差分を読みやすく・ファイルを小さくする
  const lines = collection.features.map((f) => JSON.stringify(f));
  const head = JSON.stringify({ type: collection.type, meta: collection.meta });
  const body = `${head.slice(0, -1)},"features":[\n${lines.join(",\n")}\n]}\n`;
  return writeFile(path, body);
}

async function buildSample() {
  const dir = join(root, "tests/fixtures/gsi");
  const emergency = JSON.parse(await readFile(join(dir, "13999_2.geojson"), "utf8"));
  const evacuation = JSON.parse(await readFile(join(dir, "13999_1.geojson"), "utf8"));
  return convertGsi(
    { emergency: [emergency], evacuation: [evacuation] },
    {
      source: "sample",
      region: "架空区（動作確認用の架空のデータ）",
      generatedAt: "2026-01-01",
      municipalities: [{ code: "13999", name: "東京都架空区（架空）" }],
      attribution: "架空のサンプルデータ（国土地理院のデータの形式だけをまねたもの）",
    },
  ).collection;
}

const sample = await buildSample();
await write(outSample, sample);
console.log(`sample: ${sample.features.length} 件 → public/data/shelters-sample.geojson`);
if (process.argv.includes("--sample")) process.exit(0);

try {
  const history = parseHistory(await fetchText(`${BASE}/publicHistoryCSV/publicHistoryListData.csv`));
  const emergency = [];
  const evacuation = [];
  const municipalities = [];
  for (const code of config.municipalities) {
    const info = history.get(code);
    if (!info) throw new Error(`公開状況の一覧に ${code} がありません（市区町村コードを確かめてください）`);
    // ファイル名の末尾: _2 = 指定緊急避難場所、_1 = 指定避難所（ダウンロードページの作りに合わせる）
    if (info.emergency) {
      emergency.push(await fetchJson(`${BASE}/geoJSON/${code}_2.geojson`));
      await sleep(DELAY_MS);
    }
    if (info.evacuation) {
      evacuation.push(await fetchJson(`${BASE}/geoJSON/${code}_1.geojson`));
      await sleep(DELAY_MS);
    }
    municipalities.push({ code, name: info.name, updated: info.updated, note: info.note });
    console.log(`  ${code} ${info.name}（更新 ${info.updated ?? "不明"}）${info.note ? ` … ${info.note}` : ""}`);
  }
  const { collection, stats } = convertGsi(
    { emergency, evacuation },
    {
      source: "gsi",
      region: config.region,
      generatedAt: new Date().toISOString().slice(0, 10),
      municipalities,
      attribution: ATTRIBUTION,
    },
  );
  await write(outReal, collection);
  console.log(
    `gsi: 入力 ${stats.input} 件 / まとめた ${stats.merged} 件 / 落とした ${stats.skipped} 件 / 位置のずれでまとめなかった ${stats.conflicts} 組 → ${stats.output} 件（public/data/shelters.geojson）`,
  );
  for (const c of stats.conflictList) {
    console.warn(
      `  位置のずれ ${c.distanceM} m: ${c.name}（${c.address}）… 両方に注記し、チェックポイントの候補から外します`,
    );
  }
} catch (error) {
  console.warn(`国土地理院のデータを取得できませんでした: ${error instanceof Error ? error.message : error}`);
  try {
    await readFile(outReal);
    console.warn("今ある public/data/shelters.geojson をそのまま使います。");
  } catch {
    console.error(
      "public/data/shelters.geojson がありません。ネットワークにつながる環境で npm run data をやり直してください。",
    );
    process.exitCode = 1;
  }
}
