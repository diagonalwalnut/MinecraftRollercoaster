// Zips both packs into dist/RollerCoasters.mcaddon (open it to import into Minecraft).
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import JSZip from "jszip";

const zip = new JSZip();
function add(dir, prefix) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) add(full, prefix);
    else zip.file(`${prefix}/${relative(prefix === "RollerCoasterBP" ? "packs/RollerCoasterBP" : "packs/RollerCoasterRP", full)}`, readFileSync(full));
  }
}
add("packs/RollerCoasterBP", "RollerCoasterBP");
add("packs/RollerCoasterRP", "RollerCoasterRP");
mkdirSync("dist", { recursive: true });
const data = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
writeFileSync("dist/RollerCoasters.mcaddon", data);
console.log(`Wrote dist/RollerCoasters.mcaddon (${(data.length / 1024).toFixed(0)} KB)`);
