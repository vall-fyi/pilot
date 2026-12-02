// Build the unpacked extension into extension/dist: bun build bundles the TS, static files are copied as-is.
// Usage: bun extension/build.ts [--server wss://pilot.vall.fyi/ws]   then Chrome → Load unpacked → extension/dist
import { $ } from "bun";
const dir = import.meta.dir, out = `${dir}/dist`;
await $`rm -rf ${out} && mkdir -p ${out} && cp -r ${dir}/static/. ${out}/ && cp ${dir}/manifest.json ${out}/`;
const builds = [
  { entry: "src/sw/index.ts", name: "sw.js", format: "esm" as const },
  { entry: "src/content/index.ts", name: "content.js", format: "iife" as const }, // classic script: also injected on demand
  { entry: "src/popup.ts", name: "popup.js", format: "iife" as const },
  { entry: "src/options.ts", name: "options.js", format: "iife" as const },
];
for (const b of builds) {
  const r = await Bun.build({ entrypoints: [`${dir}/${b.entry}`], format: b.format, target: "browser", minify: false });
  if (!r.success) { console.error(r.logs.join("\n")); process.exit(1); }
  await Bun.write(`${out}/${b.name}`, r.outputs[0]);
}
console.log(`extension built: ${out}`);
