# 開発の手引き

## 準備

Node.js 22 以上が必要です。

```bash
npm ci
```

## 手元での確認（変更を出す前に全部通す）

```bash
npm run lint       # Biome（書式と lint）。直せるものは npm run format で直る
npm run typecheck  # TypeScript
npm test           # Vitest。同梱のサンプルと取り込み済みのデータだけを使い、ネットワークは使わない
npm run build      # dist/ に静的サイトができる
```

画面を変えたときは `npm run dev` で開き、`?demo=1`（外部の API に問い合わせない）と、付けない場合の両方で確かめてください。

## 任意の確認

```bash
npm run build
CHROME_PATH=/usr/bin/google-chrome npm run screenshot   # docs/ のスクリーンショットを撮り直す（横はみ出し・CSP 違反も検査）
npm run data                                            # 国土地理院から避難所のデータを取り込み直す（ネットワークが必要）
```

`CHROME_PATH` は `.env.example` を `.env` にコピーして書いてもかまいません。

## 決まりごと

- 外部サービス（地図タイル・Overpass・ルーティング）には、利用者の操作なしに何度も送らない。間隔の制限（`RateGate`）を外さない。
- 帰属表示（OpenStreetMap・国土地理院・ルーティング）を消したり、隠れる位置に動かしたりしない。
- 従量課金の API や、API キーが要るサービスを組み込まない。
- 依存は増やしすぎない。追加するときは版を固定する（`package-lock.json` を一緒にコミット）。
- サンプルやテストのデータは架空のものだけにする（名前に「架空」「サンプル」を入れる）。
- 防災の知識を足すときは、確かめられる出典（公的機関のページ）を `src/lib/tips.ts` に書く。
