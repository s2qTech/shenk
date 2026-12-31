// Development only. Regenerate the offline Android fallbacks with @napi-rs/canvas.
// They must depict the same frame shown before the first continuous playback tick.
const {createCanvas} = require("@napi-rs/canvas");
const {writeFileSync} = require("node:fs");
const {join} = require("node:path");
const catalog = require("../assets/motion/catalog.json");
require("../assets/motion/renderer.js");
require("../assets/motion/ink.js");
const canvas = createCanvas(336, 300);
const draw = globalThis.ShenkInk.createRenderer(canvas);
for (const entry of catalog.filter(m => m.animated)) {
  if (!/^[a-z][a-z0-9_]{0,47}$/.test(entry.id)) throw Error("Invalid catalogue id");
  draw(entry.id, entry.phase);
  writeFileSync(join(__dirname, "../android-app/app/src/main/assets/poses", entry.id + ".webp"),
    canvas.toBuffer("image/webp", 95));
}
