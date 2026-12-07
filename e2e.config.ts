// E2E テスト（e2e.com の e2e）。ふつうの手順は、記録した操作（.e2e/cache/）を再生するだけで、AI は呼ばない。
// 記録・作り直し（手元だけ）: Claude Code にログインした状態で npm run e2e:record（E2E_RECORD=1）
//   AI の手順（agent.act）は Claude Code（claudeCode）が画面を見て操作し、その操作を .e2e/cache/ に記録する。
//   記録はコミットする。npm run e2e と CI は --strict-cache で再生だけを行い、記録と画面がずれたら失敗する。
//   E2E_RECORD=1 でないときは、記録を再生するだけの実行役（replayOnly）にするので、記録の無い手順（テストを足した・
//   指示を変えた）も AI を呼ばずに失敗する。
// 外部のサービスには送らない: ?demo=1（Overpass・ルーティングに送らない）と &tiles=off（地図タイルを読まない）で開き、
//   さらにテストの中で localhost 以外への通信を止めて、0 件であることを確かめる。

import { claudeCode } from "@e2e-dev/acp";
import { web } from "@e2e-dev/web";
import type { E2EConfig, StepExecutor } from "e2e";

const port = Number(process.env.E2E_PORT ?? 4174);
const record = process.env.E2E_RECORD === "1";

// 記録の再生だけを行う実行役。記録があれば e2e が再生し（runStep は呼ばれない）、無い・合わないときだけ呼ばれて失敗を返す。
// 記録の鍵は実行役ではなく agents の名前（default）で決まるので、Claude Code で作った記録をそのまま再生できる
const replayOnly: StepExecutor = {
  name: "replay-only",
  version: "1",
  cache: "inherit",
  async runStep() {
    return {
      status: "blocked",
      errorCode: "AUTOMATION_UNSUPPORTED",
      summary:
        "この手順の記録が無いか、画面と合いません。npm run e2e:record で記録し直してください（AI は呼んでいません）",
    };
  },
};

export default {
  tests: ["tests/e2e/**/*.e2e.ts"],
  targets: [
    {
      engine: web({ viewport: { width: 1280, height: 800 }, locale: "ja-JP", timezoneId: "Asia/Tokyo" }),
      app: {
        url: `http://localhost:${port}/`,
        // 記録の鍵に URL（ポート）を使わない（E2E_PORT を変えても同じ記録を使う）
        identity: "shuden-walk",
        command: {
          executable: "npx",
          args: ["vite", "preview", "--port", String(port), "--strictPort"],
          log: ".e2e/logs/app.log",
        },
      },
    },
  ],
  // API キーは渡さない（Claude Code のログインで動かす。環境に ANTHROPIC_API_KEY があっても使わない）
  agents: {
    default: {
      executor: record ? claudeCode({ model: "sonnet", env: { ANTHROPIC_API_KEY: "" } }) : replayOnly,
    },
  },
} satisfies E2EConfig;
