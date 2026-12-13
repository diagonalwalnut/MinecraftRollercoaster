// Stamps the version from VERSION into both manifests, then packages the add-on.
//
// Bump VERSION before every release so Minecraft sees a newer pack version. In-game pack names
// stay fixed (a changed name makes Minecraft treat it as a different add-on); the version shows in
// the manifest version, the pack description and the download file names.
//
// Writes to dist/ (and, with --release, also copies into releases/ for committing):
//   RollerCoasters_vX.Y.Z.mcaddon      both packs, double-click to import
//   RollerCoasters_BP_vX.Y.Z.mcpack    behavior pack alone
//   RollerCoasters_RP_vX.Y.Z.mcpack    resource pack alone
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import JSZip from "jszip";

const PACKS = { BP: "packs/RollerCoasterBP", RP: "packs/RollerCoasterRP" };
const FOLDERS = { BP: "RollerCoasters_BP", RP: "RollerCoasters_RP" };
const NAMES = { BP: "Roller Coasters (Behavior)", RP: "Roller Coasters (Resources)" };
const DESCRIPTIONS = {
  BP: "Lay out track, close the loop, add a Station, and ride. Requires the Roller Coasters resource pack.",
  RP: "Textures, models and sounds for the Roller Coasters add-on.",
};

const versionText = readFileSync("VERSION", "utf8").trim();
if (!/^\d+\.\d+\.\d+$/.test(versionText)) throw new Error(`VERSION must look like 1.2.3, got "${versionText}"`);
const version = versionText.split(".").map(Number);

// ---- stamp manifests ----
const manifests = Object.fromEntries(
  Object.entries(PACKS).map(([k, dir]) => [k, JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"))]),
);
const rpUuid = manifests.RP.header.uuid;
for (const [k, m] of Object.entries(manifests)) {
  m.header.version = version;
  m.header.name = NAMES[k];
  m.header.description = `Version ${versionText}. ${DESCRIPTIONS[k]}`;
  for (const mod of m.modules) mod.version = version;
  for (const dep of m.dependencies ?? []) if (dep.uuid === rpUuid) dep.version = version;
  writeFileSync(join(PACKS[k], "manifest.json"), JSON.stringify(m, null, 2) + "\n");
}

// ---- validate ----
let errors = 0;
const files = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const full = join(dir, n);
    return statSync(full).isDirectory() ? files(full) : [full];
  });
for (const dir of Object.values(PACKS)) {
  for (const f of files(dir).filter((f) => f.endsWith(".json"))) {
    try {
      JSON.parse(readFileSync(f, "utf8"));
    } catch (e) {
      console.error(`INVALID JSON ${f}: ${e.message}`);
      errors++;
    }
  }
}
if (!manifests.BP.dependencies.some((d) => d.uuid === rpUuid)) {
  console.error("BP manifest does not depend on the RP uuid");
  errors++;
}
const uuids = Object.values(manifests).flatMap((m) => [m.header.uuid, ...m.modules.map((x) => x.uuid)]);
if (new Set(uuids).size !== uuids.length) {
  console.error("Duplicate UUIDs in manifests");
  errors++;
}
try {
  statSync(join(PACKS.BP, "scripts/main.js"));
} catch {
  console.error("Missing scripts/main.js; run `npm run build` first");
  errors++;
}
if (errors) process.exit(1);

// ---- zip ----
async function writeZip(target, keys) {
  const zip = new JSZip();
  for (const k of keys) {
    for (const f of files(PACKS[k])) {
      const rel = relative(PACKS[k], f).split("\\").join("/");
      zip.file(keys.length > 1 ? `${FOLDERS[k]}/${rel}` : rel, readFileSync(f));
    }
  }
  writeFileSync(target, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
}

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist");
const v = `v${versionText}`;
const outputs = [
  [`RollerCoasters_${v}.mcaddon`, ["BP", "RP"]],
  [`RollerCoasters_BP_${v}.mcpack`, ["BP"]],
  [`RollerCoasters_RP_${v}.mcpack`, ["RP"]],
];
for (const [name, keys] of outputs) await writeZip(join("dist", name), keys);

if (process.argv.includes("--release")) {
  rmSync("releases", { recursive: true, force: true });
  mkdirSync("releases");
  for (const [name] of outputs) copyFileSync(join("dist", name), join("releases", name));
}
console.log(`Version ${versionText}. Built: ${readdirSync("dist").join(", ")}`);
