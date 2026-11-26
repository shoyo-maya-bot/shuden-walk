// 読み込みや問い合わせに失敗したときの戻り先。架空のサンプルは ?demo=1 のときだけ使う。
import type { ShelterCollection } from "./shelters.ts";

/** 避難所データとして読みに行くファイル（順に試す） */
export function shelterFiles(demo: boolean): string[] {
  return demo ? ["shelters.geojson", "shelters-sample.geojson"] : ["shelters.geojson"];
}

/** 読み込んだデータを画面に出してよいか。本番では架空のサンプルを実在の地図に出さない */
export function acceptShelters(c: ShelterCollection | null, demo: boolean): c is ShelterCollection {
  if (!c || c.features.length === 0) return false;
  return demo || c.meta.source === "gsi";
}

/** 周辺を探すのに失敗したとき。デモではサンプル、本番ではエラーを出して何も描かない */
export function poiFallback(demo: boolean): "sample" | "error" {
  return demo ? "sample" : "error";
}
