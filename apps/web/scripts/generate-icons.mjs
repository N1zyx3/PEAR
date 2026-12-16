import { mkdir } from "node:fs/promises";
import path from "node:path";

import sharp from "sharp";

/**
 * Renders the PWA icon set from one vector source.
 *
 * Run with `node scripts/generate-icons.mjs` from `apps/web` whenever the
 * brand mark changes, then commit the generated PNGs in `public/icons`.
 */

const OUT_DIR = path.resolve(process.cwd(), "public/icons");

const GRID = Array.from({ length: 7 }, (_, index) => {
  const position = 64 * (index + 1);
  return `<path d="M${position} 0V512M0 ${position}H512" stroke="#2a3624" stroke-width="2" opacity="0.35"/>`;
}).join("");

function emblem({ scale = 1 } = {}) {
  const transform = `translate(256 256) scale(${scale}) translate(-256 -256)`;
  return `
    <g transform="${transform}">
      <circle cx="256" cy="256" r="178" fill="#141a11" stroke="#2a3624" stroke-width="6"/>
      <circle cx="256" cy="256" r="178" fill="none" stroke="#ffb000" stroke-width="2" opacity="0.25"/>
      <path d="M188 160H330V206H240V352H188Z" fill="#ffb000"/>
      <path d="M240 206H330V252H240Z" fill="#c98a12" opacity="0.7"/>
      <circle cx="334" cy="334" r="16" fill="#78a26f"/>
      <circle cx="334" cy="334" r="30" fill="none" stroke="#78a26f" stroke-width="2" opacity="0.4"/>
    </g>`;
}

function svg({ scale }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
    <rect width="512" height="512" fill="#0b0e09"/>
    ${GRID}
    <rect x="14" y="14" width="484" height="484" fill="none" stroke="#2a3624" stroke-width="4"/>
    ${emblem({ scale })}
  </svg>`;
}

const targets = [
  { file: "icon-192.png", size: 192, scale: 1 },
  { file: "icon-512.png", size: 512, scale: 1 },
  { file: "maskable-512.png", size: 512, scale: 0.78 },
  { file: "apple-touch-icon.png", size: 180, scale: 1 },
];

await mkdir(OUT_DIR, { recursive: true });

for (const target of targets) {
  const source = Buffer.from(svg({ scale: target.scale }));
  await sharp(source)
    .resize(target.size, target.size)
    .png({ compressionLevel: 9 })
    .toFile(path.join(OUT_DIR, target.file));
  console.log(`rendered ${target.file}`);
}
