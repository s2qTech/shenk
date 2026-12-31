// Stage a local candidate from the application's own precache list. No remote or Git operations.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createHash } from "node:crypto";

const root = fs.realpathSync(path.resolve(import.meta.dirname, "../.."));
const origin = "https://web.shenk.top";
const asset = /^(assets\/motion\/(?:renderer\.js|ink\.js|catalog\.json|art\/(?:march|squat|stretch|walk|wallpush|plank)\.png)|assets\/fonts\/(?:inter-latin\.woff2|Inter-OFL\.txt)|assets\/coach\/(?:(?:deepseek|openai)\.svg|LICENSE\.txt)|index\.html|src\/[a-z0-9-]+\.(js|css)|assets\/icons\/feather\/[a-z0-9-]+\.svg|(?:assets\/(?:app|sports|illustrations)|brand-assets)\/[a-z0-9-]+\.png)$/;

export function webManifest() {
  const source = fs.readFileSync(path.join(root, "sw.js"), "utf8");
  const { release, paths } = vm.runInNewContext(source + "\n({release: CACHE_NAME.slice(CACHE_PREFIX.length), paths: STATIC_PATHS})",
    { URL, self: { location: { href: origin + "/sw.js" }, addEventListener() {} } }, { timeout: 1000 });
  const names = new Set(["sw.js", "assets/icons/feather/LICENSE"]);
  for (const entry of paths) {
    if (entry === "./") continue;
    const name = entry.split("?")[0].slice(2);
    if (!entry.startsWith("./") || !asset.test(name) || names.has(name)) throw new Error("Unexpected precache path: " + entry);
    names.add(name);
  }
  if (!names.has("index.html")) throw new Error("Missing web entry point");
  const files = Array.from(names).sort().map(name => {
    const file = path.join(root, name);
    if (fs.realpathSync(file) !== file) throw new Error("Unexpected link: " + name);
    return { path: name, sha256: createHash("sha256").update(fs.readFileSync(file)).digest("hex") };
  });
  return { release, origin, api: "https://api.shenk.top/api", files };
}

if (import.meta.main) {
  const manifest = webManifest();
  const destination = path.resolve(process.argv[2]);
  const outputs = path.join(root, "outputs");
  const parent = fs.realpathSync(path.dirname(destination));
  if (parent !== outputs && !parent.startsWith(outputs + path.sep)) {
    throw new Error("Choose a new directory inside outputs");
  }
  fs.mkdirSync(destination);
  for (const file of manifest.files) {
    const target = path.join(destination, "public", file.path);
    const data = fs.readFileSync(path.join(root, file.path));
    if (createHash("sha256").update(data).digest("hex") !== file.sha256) throw new Error("Source changed: " + file.path);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data, { flag: "wx" });
  }
  fs.writeFileSync(path.join(destination, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", { flag: "wx" });
  console.log(manifest.release, manifest.files.length, "static files staged");
}
