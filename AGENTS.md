# AI エージェント向けの作業メモ

## これは何か

終電を逃したときに歩いて帰る道と、道の近くの指定緊急避難場所・途中で休めそうな場所（トイレ・24 時間の店・公園）を地図に出す静的 Web アプリ。防災の情報として誤解を招かないことを最優先にする。TypeScript + Vite + Leaflet。GitHub Pages で公開する。

## 構成

- `index.html` … 画面の骨組み。`src/main.ts` が中身を入れる
- `src/main.ts` … 地図（Leaflet）と画面の配線。計算は `src/lib/` に任せる
- `src/config.ts` … 地図タイル・Overpass・ルーティングの URL（`VITE_` の環境変数で差し替え）と、問い合わせ間隔
- `src/lib/` … 画面に依存しない処理。テストはここを対象にする
  - `geo.ts`（距離・経路への投影）、`corridor.ts`（経路ぞいの抽出・チェックポイント選び）、`shelters.ts`（国土地理院 GeoJSON の変換と読み込み時の検査。備考・受入対象者・位置のずれを持つ）、`coverage.ts`（災害の種類での候補選び・候補から外す施設・データの無い区・候補の無い区間）、`walk.ts`（道のりの倍率・通過の判定）、`policy.ts`（失敗したときの戻り先。サンプルはデモだけ）、`overpass.ts`（問い合わせ文・応答の解釈）、`router.ts`（OSRM の URL・応答の検査・`RateGate`）、`mission.ts`（時間・カロリー・距離の段階）、`tips.ts`（防災メモと出典）、`presets.ts`、`hash.ts`、`format.ts`
- `scripts/fetch-shelters.mjs` … 国土地理院から `scripts/shelters.config.json` の市区町村分を取り込み、`public/data/shelters.geojson` を作る（Node の型の取り除きで `src/lib/shelters.ts` を直接読む）
- `scripts/screenshot.mjs` … `dist/` を配信して Playwright で `docs/*.png` を撮る
- `public/data/` … `shelters.geojson`（国土地理院のデータを加工したもの、PDL1.0）、`shelters-sample.geojson`・`sample-pois.json`（架空）
- `tests/` … Vitest。`tests/fixtures/gsi/` は国土地理院の形式をまねた架空のデータ（壊れた行を含む）
- `vite.config.ts` … `base: "./"` と、ビルド時に CSP を `index.html` に入れるプラグイン

## 確認コマンド

```bash
npm ci
npm run lint && npm run typecheck && npm test && npm run build
```

E2E テスト（`tests/e2e/`・`e2e.config.ts`）は `npm run build` のあと `npm run e2e`。記録（`.e2e/cache/`）の再生だけで、AI は呼ばない。
記録を作り直す `npm run e2e:record`（`E2E_RECORD=1`）は Claude Code（ログイン済みのもの）を呼ぶので、人が指示したときだけ実行する。`ANTHROPIC_API_KEY` は渡さない（`e2e.config.ts` で空にしている）。`E2E_RECORD=1` でないときは記録を再生するだけの実行役（`replayOnly`）にする作りを崩さない。
E2E では `?demo=1&tiles=off` で開き、localhost 以外への通信を止めて 0 件であることを確かめる（外したり、外部に通信する E2E を足したりしない）。
結果の確かめは `expect` で書く（`agent.assert` など AI の判定だけで合否を決めない）。

CI（`.github/workflows/ci.yml`）は Ubuntu と Windows で `npm ci --ignore-scripts`・lint・型・テスト・ビルドを回す。`pages.yml` は main への push でビルドして GitHub Pages に出す。

## やってはいけないこと

- 外部サービスに自動で・続けて問い合わせる処理を足す（ページを開いただけで Overpass やルーティングに送る、`RateGate` を外す、地図タイルを先読み・一括取得する）
- 帰属表示（OSM・国土地理院・ルーティング）や「ご利用上の注意」の表示を消す・隠す。`Referrer-Policy` を厳しくする（OSM のタイル利用規約に反する）
- CSP を緩める（`style-src` に `'unsafe-inline'` を足すなど）。画面に入れる文字列は `escapeHtml` を通す。HTML に `style` 属性を書かない
- 国土地理院データの「備考」「その他の事項」「受入対象者」を捨てる。受入対象者の指定がある施設や、位置が資料によってずれている施設（`conflictM`）をチェックポイントの候補に戻す
- 本番（`?demo=1` でないとき）で架空のサンプルに切り替える。`public/data/shelters.geojson` に架空のサンプルを書く
- 「途中で寄れる避難所」「ここに行けば安全」と読める書き方をする。指定避難所を、災害発生時に逃げ込む先のように扱う
- 外部に送る座標の丸め（ルーティング 5 桁・Overpass 4 桁）を外す。間隔の制限やキャッシュを端末に保存する処理を外す
- 読み込んだ JSON（避難所・Overpass・ルーティング）を検査せずに使う。`parseShelterCollection`・`parseOverpass`・`parseRoute` を通す
- 従量課金の API・API キーが要るサービスを組み込む。`.env` をコミットする
- テストでネットワークを使う（同梱のサンプルとフィクスチャを使う）
- 実在の店・人・会社のデータをサンプルに入れる。終電の時刻など実在の鉄道会社のデータを入れる
- 国土地理院のデータを加工したものを、国土地理院が作ったように見せる（出典は「加工して作成」と書く）
