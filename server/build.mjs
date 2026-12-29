import { skillText } from "./src/coach-skill.ts";
import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

await build({
  entryPoints: { main: "src/main.ts", worker: "../cloudflare/worker.js", executor: "src/executor.ts" },
  outdir: "dist",
  bundle: true,
  define: { __SHENK_SKILL_JSON__: JSON.stringify(JSON.stringify(skillText)) },
  platform: "node",
  target: "node24",
  format: "esm",
  packages: "external",
  alias: { "cloudflare:workers": fileURLToPath(new URL("./src/workflow-base.ts", import.meta.url)) },
  plugins: [{
    name: "ecs-worker-boundary",
    setup(plugin) {
      plugin.onLoad({ filter: /cloudflare[\\/]worker\.js$/ }, async ({ path }) => ({
        contents: `import { providerFetch as fetch } from ${JSON.stringify(fileURLToPath(new URL("./src/outbound.ts", import.meta.url)))};\n`
          + await readFile(path, "utf8")
          + "\nexport const ecsBoundary = { requireAuth, assertAiReviewRole, readJson, json, validateAiProvider, validateDailyReviewSnapshot, sealDailyReviewPayload, openDailyReviewPayload, generateDailyReview, dailyReviewJobResponse, safeAiErrorCode, coachPolicy, coachVoice, callCompatibleAi };\n",
        loader: "js"
      }));
    }
  }]
});
