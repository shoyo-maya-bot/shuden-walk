// E2E テスト（e2e.com の e2e）。ふつうの手順は、記録した操作（.e2e/cache/）を再生するだけで、AI は呼ばない。
// 記録・作り直し（手元だけ）: Claude Code にログインした状態で npm run e2e:record
//   AI の手順（agent.act）は Claude Code（claudeCode）が画面を見て操作し、その操作を .e2e/cache/ に記録する。
//   記録はコミットする。CI は npm run e2e（--strict-cache）で再生だけを行い、記録と画面がずれたら AI を呼ばずに失敗する。
// 外部のサービスには送らない: ?demo=1（Overpass・ルーティングに送らない）と &tiles=off（地図タイルを読まない）で開き、
//   さらにテストの中で localhost 以外への通信を止めて、0 件であることを確かめる。

import { claudeCode } from "@e2e-dev/acp";
import { web } from "@e2e-dev/web";
import type { E2EConfig } from "e2e";

const port = Number(process.env.E2E_PORT ?? 4174);

export default {
  tests: ["tests/e2e/**/*.e2e.ts"],
  targets: [
    {
      engine: web({ viewport: { width: 1280, height: 800 }, locale: "ja-JP", timezoneId: "Asia/Tokyo" }),
      app: {
        url: `http://localhost:${port}/`,
        command: {
          executable: "npx",
          args: ["vite", "preview", "--port", String(port), "--strictPort"],
          log: ".e2e/logs/app.log",
        },
      },
    },
  ],
  agents: { default: { executor: claudeCode({ model: "sonnet" }) } },
} satisfies E2EConfig;
