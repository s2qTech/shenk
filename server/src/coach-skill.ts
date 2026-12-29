import { readFileSync } from "node:fs";

// Only these checked-in references can be packaged. Neither conversation data
// nor provider output is interpolated into a module path or the system message.
const sections = ["adapt", "progress", "recovery", "movement", "review", "plan"] as const;
export type Section = (typeof sections)[number];
type Skill = Record<"core" | Section, string>;
declare const __SHENK_SKILL_JSON__: string;

function loadSkill(): Skill {
  const read = (name: string) => readFileSync(new URL("./skills/shenk-coach/" + name + ".md", import.meta.url), "utf8")
    .replaceAll("\r\n", "\n").trim();
  const skill = read("SKILL").replace(/^---\n[\s\S]+?\n---\n/, "").split("## 按需参考")[0].trim();
  if (!skill.startsWith("# 身刻私人教练")) throw new Error("invalid_coach_skill");
  const result = { core: skill } as Skill;
  for (const section of sections) {
    result[section] = read("references/" + section);
    if (!result[section].startsWith("# ")) throw new Error("invalid_coach_reference");
  }
  return result;
}

// Node's source tests read Markdown once. The deployed bundle embeds the same text.
export const skillText: Skill = typeof __SHENK_SKILL_JSON__ === "undefined" ? loadSkill() : JSON.parse(__SHENK_SKILL_JSON__);

export function skillFor(topics: Set<Section>, tone: unknown, detail: unknown, stable = false) {
  const voice = tone === "warm" ? "温和、有分寸，留意对方此刻的感受。"
    : tone === "direct" ? "开门见山，少铺垫，给对方选择的余地。"
    : "沉稳、平等地交流，直接说清自己的判断。";
  const depth = detail === "explain" ? "需要解释时，讲清你用到的证据和取舍。" : "优先用一到三句话说清，复杂规划可分段。";
  // Keep common instructions together before any turn-specific reference.
  const core = [skillText.core, voice + depth];
  if (!stable) core.push(...Array.from(topics, t => skillText[t]));
  return core.join("\n\n");
}
