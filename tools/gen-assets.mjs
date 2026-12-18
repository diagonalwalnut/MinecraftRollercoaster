// Generates block definitions, textures and texture atlases for the packs.
// Run with `npm run gen`. Output is committed so the packs work without running this.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Canvas } from "./png.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BP = join(ROOT, "packs/RollerCoasterBP");
const RP = join(ROOT, "packs/RollerCoasterRP");
const BLOCK_FORMAT = "1.21.60";

const write = (path, data) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof data === "string" || Buffer.isBuffer(data) ? data : JSON.stringify(data, null, 2) + "\n");
};

// Segment colours, most distinct first. Index = rc:color state.
const COLORS = [
  ["red", 0xb02e26],
  ["orange", 0xf9801d],
  ["yellow", 0xfed83d],
  ["lime", 0x80c71f],
  ["cyan", 0x169c9c],
  ["light_blue", 0x3ab3da],
  ["blue", 0x3c44aa],
  ["purple", 0x8932b8],
  ["magenta", 0xc74ebd],
  ["pink", 0xf38baa],
  ["green", 0x5e7c16],
  ["brown", 0x835432],
  ["white", 0xf9fffe],
  ["light_gray", 0x9d9d97],
  ["gray", 0x474f52],
  ["black", 0x1d1d21],
];

const rgb = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const WHITE = [255, 255, 255];
const BLACK = [0, 0, 0];
const DARK = [70, 70, 74];

// ---------- symbol masks (16x16) ----------
const symbols = {
  track: (x, y) => x === 4 || x === 11 || ((y % 4 === 1) && x >= 3 && x <= 12),
  up: (x, y) => y >= 4 && y <= 11 && Math.abs(x - 7.5) <= (y - 3) * 0.6,
  down: (x, y) => y >= 4 && y <= 11 && Math.abs(x - 7.5) <= (12 - y) * 0.6,
  // a ring, for a loop-de-loop
  loop: (x, y) => Math.abs(Math.hypot(x - 7.5, y - 7.5) - 4.2) < 1.05,
  booster: (x, y) => {
    // two chevrons pointing up
    const c = (yy) => Math.abs(x - 7.5) <= 5 && Math.abs(yy - (8 - Math.abs(x - 7.5) * 0.8)) < 1.1;
    return c(14 - y) || c(9 - y);
  },
};

const textures = {}; // atlas name -> path (without extension)

function saveTexture(name, canvas) {
  const rel = `textures/blocks/rc/${name}`;
  write(join(RP, rel + ".png"), canvas.png());
  textures[name] = rel;
}

function groundTop(kind, look) {
  const c = new Canvas(16, 16);
  const mask = symbols[kind];
  let bg, fg, border;
  if (look.lit === false) {
    bg = DARK;
    fg = [100, 100, 106];
    border = [50, 50, 54];
  } else {
    const base = rgb(COLORS[look.color][1]);
    bg = look.glow ? mix(base, WHITE, 0.35) : base;
    fg = look.color === 12 ? [40, 40, 40] : WHITE; // dark symbol on white
    border = look.glow ? WHITE : mix(base, BLACK, 0.35);
  }
  c.fill(bg);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      if (x === 0 || y === 0 || x === 15 || y === 15) c.set(x, y, border);
      else if (mask(x, y)) c.set(x, y, fg);
    }
  return c;
}

function groundSide(look) {
  const c = new Canvas(16, 16);
  if (look.lit === false) {
    c.fill(DARK);
    c.fill([50, 50, 54], 0, 0, 16, 1);
  } else {
    const base = rgb(COLORS[look.color][1]);
    c.fill(look.glow ? mix(base, WHITE, 0.35) : mix(base, BLACK, 0.15));
    c.fill(look.glow ? WHITE : mix(base, BLACK, 0.4), 0, 0, 16, 1);
  }
  return c;
}

// ---------- ground layout blocks ----------
const GROUND = {
  track: "Coaster Track",
  up: "Coaster Up",
  down: "Coaster Down",
  booster: "Coaster Booster",
  loop: "Coaster Loop",
};

const plateGeometry = {
  format_version: "1.12.0",
  "minecraft:geometry": [
    {
      description: { identifier: "geometry.rc_plate", texture_width: 16, texture_height: 16 },
      bones: [
        {
          name: "root",
          pivot: [0, 0, 0],
          cubes: [
            {
              origin: [-8, 0, -8],
              size: [16, 4, 16],
              uv: {
                north: { uv: [0, 12], uv_size: [16, 4] },
                south: { uv: [0, 12], uv_size: [16, 4] },
                east: { uv: [0, 12], uv_size: [16, 4] },
                west: { uv: [0, 12], uv_size: [16, 4] },
                up: { uv: [16, 16], uv_size: [-16, -16] },
                down: { uv: [0, 0], uv_size: [16, 16] },
              },
            },
          ],
        },
      ],
    },
  ],
};
write(join(RP, "models/blocks/rc_plate.geo.json"), plateGeometry);

for (let ci = 0; ci < COLORS.length; ci++) {
  saveTexture(`side_c${ci}`, groundSide({ lit: true, color: ci }));
  saveTexture(`side_c${ci}_glow`, groundSide({ lit: true, color: ci, glow: true }));
}
saveTexture("side_dark", groundSide({ lit: false }));

const materials = (top, side, render = "opaque") => ({
  "*": { texture: `rc_${side}`, render_method: render },
  up: { texture: `rc_${top}`, render_method: render },
});

for (const [kind, title] of Object.entries(GROUND)) {
  saveTexture(`${kind}_dark`, groundTop(kind, { lit: false }));
  const permutations = [];
  for (let ci = 0; ci < COLORS.length; ci++) {
    saveTexture(`${kind}_c${ci}`, groundTop(kind, { lit: true, color: ci }));
    saveTexture(`${kind}_c${ci}_glow`, groundTop(kind, { lit: true, color: ci, glow: true }));
    permutations.push({
      condition: `q.block_state('rc:lit') && !q.block_state('rc:complete') && q.block_state('rc:color') == ${ci}`,
      components: {
        "minecraft:material_instances": materials(`${kind}_c${ci}`, `side_c${ci}`),
        "minecraft:light_emission": 3,
      },
    });
    permutations.push({
      condition: `q.block_state('rc:lit') && q.block_state('rc:complete') && q.block_state('rc:color') == ${ci}`,
      components: {
        "minecraft:material_instances": materials(`${kind}_c${ci}_glow`, `side_c${ci}_glow`),
        "minecraft:light_emission": 12,
      },
    });
  }
  write(join(BP, `blocks/${kind}.json`), {
    format_version: BLOCK_FORMAT,
    "minecraft:block": {
      description: {
        identifier: `rc:${kind}`,
        menu_category: { category: "construction" },
        states: {
          "rc:color": { values: { min: 0, max: 15 } },
          "rc:lit": [false, true],
          "rc:complete": [false, true],
        },
      },
      components: {
        "minecraft:geometry": "geometry.rc_plate",
        "minecraft:material_instances": materials(`${kind}_dark`, "side_dark"),
        "minecraft:collision_box": { origin: [-8, 0, -8], size: [16, 4, 16] },
        "minecraft:selection_box": { origin: [-8, 0, -8], size: [16, 4, 16] },
        "minecraft:destructible_by_mining": { seconds_to_destroy: 0.2 },
        "minecraft:destructible_by_explosion": { explosion_resistance: 3 },
        "minecraft:light_dampening": 0,
        "minecraft:map_color": "#8a8a8a",
        "minecraft:display_name": `tile.rc:${kind}.name`,
      },
      permutations,
    },
  });
}

// ---------- built track ----------
const RAIL_GRAY = [160, 160, 168];
const RAIL_GOLD = [250, 200, 40];
const TIE = [110, 78, 45];
const TIE_BOOST = [190, 40, 30];

function railTexture(shape, boost) {
  const c = new Canvas(16, 16);
  const rail = boost ? RAIL_GOLD : RAIL_GRAY;
  const tie = boost ? TIE_BOOST : TIE;
  const straight = (along) => {
    for (let a = 0; a < 16; a++)
      for (let b = 0; b < 16; b++) {
        const [x, y] = along === "ns" ? [b, a] : [a, b];
        if (b === 2 || b === 13) c.set(x, y, rail);
        else if (a % 4 === 1 && b >= 1 && b <= 14) c.set(x, y, tie);
      }
  };
  if (shape === "ns" || shape === "ew") straight(shape);
  else {
    // Texture top = north, right = east. Arc centred on the corner between the two open sides.
    const centre = { ne: [16, 0], es: [16, 16], sw: [0, 16], wn: [0, 0] }[shape];
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) {
        const d = Math.hypot(x + 0.5 - centre[0], y + 0.5 - centre[1]);
        if (Math.abs(d - 13.5) < 0.75 || Math.abs(d - 2.5) < 0.75) c.set(x, y, rail);
        else if (d > 1.5 && d < 14.5) {
          const ang = Math.atan2(y + 0.5 - centre[1], x + 0.5 - centre[0]);
          const step = (Math.PI / 2) / 5;
          if (Math.abs(((ang % step) + step) % step - step / 2) < 0.07) c.set(x, y, tie);
        }
      }
  }
  return c;
}

const railSide = new Canvas(16, 16);
railSide.fill([120, 92, 54]); // oak-coloured rail bed, sits on a real oak planks block
saveTexture("rail_side", railSide);

const RAIL_SHAPES = ["ns", "ew", "ne", "es", "sw", "wn"];
const railPerms = [];
for (const shape of RAIL_SHAPES) {
  for (const boost of [false, true]) {
    const name = `rail_${shape}${boost ? "_boost" : ""}`;
    saveTexture(name, railTexture(shape, boost));
    railPerms.push({
      condition: `q.block_state('rc:shape') == '${shape}' && ${boost ? "" : "!"}q.block_state('rc:booster')`,
      components: {
        "minecraft:material_instances": {
          "*": { texture: "rc_rail_side", render_method: "alpha_test" },
          up: { texture: `rc_${name}`, render_method: "alpha_test" },
        },
        ...(boost ? { "minecraft:light_emission": 7 } : {}),
      },
    });
  }
}

write(join(RP, "models/blocks/rc_rail.geo.json"), {
  format_version: "1.12.0",
  "minecraft:geometry": [
    {
      description: { identifier: "geometry.rc_rail", texture_width: 16, texture_height: 16 },
      bones: [
        {
          name: "root",
          pivot: [0, 0, 0],
          cubes: [
            {
              origin: [-8, 0, -8],
              size: [16, 2, 16],
              uv: {
                north: { uv: [0, 14], uv_size: [16, 2] },
                south: { uv: [0, 14], uv_size: [16, 2] },
                east: { uv: [0, 14], uv_size: [16, 2] },
                west: { uv: [0, 14], uv_size: [16, 2] },
                up: { uv: [16, 16], uv_size: [-16, -16] },
                down: { uv: [0, 0], uv_size: [16, 16] },
              },
            },
          ],
        },
      ],
    },
  ],
});

const commonBuilt = {
  "minecraft:destructible_by_mining": { seconds_to_destroy: 0.5 },
  "minecraft:destructible_by_explosion": { explosion_resistance: 6 },
  "minecraft:light_dampening": 0,
  "minecraft:loot": "loot_tables/empty.json",
};

write(join(BP, "blocks/rail.json"), {
  format_version: BLOCK_FORMAT,
  "minecraft:block": {
    description: {
      identifier: "rc:rail",
      menu_category: { category: "none" },
      states: { "rc:shape": RAIL_SHAPES, "rc:booster": [false, true] },
    },
    components: {
      "minecraft:geometry": "geometry.rc_rail",
      "minecraft:material_instances": {
        "*": { texture: "rc_rail_side", render_method: "alpha_test" },
        up: { texture: "rc_rail_ns", render_method: "alpha_test" },
      },
      "minecraft:collision_box": { origin: [-8, 0, -8], size: [16, 2, 16] },
      "minecraft:selection_box": { origin: [-8, 0, -8], size: [16, 2, 16] },
      ...commonBuilt,
    },
    permutations: railPerms,
  },
});

// Slopes: one tilted plate, rising toward rc:dir.
const SLOPE_LEN = 22.63;
const slopeGeo = (dir) => {
  const alongZ = dir === "n" || dir === "s";
  // Each piece rises toward `dir`. Bedrock geometry follows Blockbench's export rules: x and y
  // rotations are stored negated (so +45 about x would raise the SOUTH end) and z rotations are
  // stored as-is (+45 about z raises the EAST end). v0.1.1 had north/south backwards and v0.1.2
  // also flipped east/west; this is the combination that matches those rules on both axes.
  const angle = { n: -45, s: 45, e: 45, w: -45 }[dir];
  return {
    description: { identifier: `geometry.rc_slope_${dir}`, texture_width: 16, texture_height: 16 },
    bones: [
      {
        name: "root",
        pivot: [0, 0, 0],
        cubes: [
          {
            origin: alongZ ? [-8, 7, -SLOPE_LEN / 2] : [-SLOPE_LEN / 2, 7, -8],
            size: alongZ ? [16, 2, SLOPE_LEN] : [SLOPE_LEN, 2, 16],
            pivot: [0, 8, 0],
            rotation: alongZ ? [angle, 0, 0] : [0, 0, angle],
            uv: {
              north: { uv: [0, 14], uv_size: [16, 2] },
              south: { uv: [0, 14], uv_size: [16, 2] },
              east: { uv: [0, 14], uv_size: [16, 2] },
              west: { uv: [0, 14], uv_size: [16, 2] },
              up: { uv: [16, 16], uv_size: [-16, -16] },
              down: { uv: [0, 0], uv_size: [16, 16] },
            },
          },
          ...wedge(dir),
        ],
      },
    ],
  };
};

// A stepped wooden wedge that fills the space under a slope, so the rail never floats.
// t runs from the low side (0) to the high side (16); the rail's underside sits about 1.4px below
// height t, so each 2px step stays a little below it.
function wedge(dir) {
  const cubes = [];
  for (let k = 1; k <= 7; k++) {
    const t0 = 2 * k;
    const h = 2 * k - 1.5;
    // Bedrock block geometry is mirrored on x (+x points west in the world), so the east-rising
    // wedge grows toward -x and the west-rising one toward +x. z is not mirrored (north is -z).
    const along = { n: [-8, 8 - (t0 + 2)], s: [-8, t0 - 8], e: [8 - (t0 + 2), -8], w: [t0 - 8, -8] }[dir];
    const alongZ = dir === "n" || dir === "s";
    const size = alongZ ? [16, h, 2] : [2, h, 16];
    const face = (w, hh) => ({ uv: [0, 0], uv_size: [w, hh], material_instance: "planks" });
    cubes.push({
      origin: [along[0], 0, along[1]],
      size,
      uv: {
        north: face(size[0], h),
        south: face(size[0], h),
        east: face(size[2], h),
        west: face(size[2], h),
        up: face(size[0], size[2]),
        down: face(size[0], size[2]),
      },
    });
  }
  return cubes;
}

// Oak-plank-like texture for the wedge under slopes (drawn here, not copied from the game).
const planks = new Canvas(16, 16);
planks.fill([162, 130, 78]);
for (let y = 3; y < 16; y += 4) planks.fill([126, 98, 56], 0, y, 16, 1);
for (let y = 0; y < 16; y += 4) planks.fill([126, 98, 56], (y * 5) % 16, y, 1, 3);
planks.fill([178, 145, 90], 2, 1, 4, 1);
planks.fill([178, 145, 90], 9, 9, 5, 1);
saveTexture("planks", planks);

write(join(RP, "models/blocks/rc_slope.geo.json"), {
  format_version: "1.12.0",
  "minecraft:geometry": ["n", "e", "s", "w"].map(slopeGeo),
});

write(join(BP, "blocks/rail_slope.json"), {
  format_version: BLOCK_FORMAT,
  "minecraft:block": {
    description: {
      identifier: "rc:rail_slope",
      menu_category: { category: "none" },
      states: { "rc:dir": ["n", "e", "s", "w"] },
    },
    components: {
      "minecraft:geometry": "geometry.rc_slope_n",
      "minecraft:material_instances": {
        "*": { texture: "rc_rail_side", render_method: "alpha_test" },
        up: { texture: "rc_rail_ns", render_method: "alpha_test" },
        planks: { texture: "rc_planks", render_method: "alpha_test" },
      },
      "minecraft:collision_box": false,
      "minecraft:selection_box": { origin: [-8, 0, -8], size: [16, 16, 16] },
      ...commonBuilt,
    },
    permutations: ["n", "e", "s", "w"].map((d) => ({
      condition: `q.block_state('rc:dir') == '${d}'`,
      components: {
        "minecraft:geometry": `geometry.rc_slope_${d}`,
        "minecraft:material_instances": {
          "*": { texture: "rc_rail_side", render_method: "alpha_test" },
          up: { texture: d === "n" || d === "s" ? "rc_rail_ns" : "rc_rail_ew", render_method: "alpha_test" },
          planks: { texture: "rc_planks", render_method: "alpha_test" },
        },
      },
    })),
  },
});

// Loop plates: a rail plate through the middle of the block, tilted in 22.5 degree steps.
// rc:tilt t means the plate rises toward the south (rc:axis ns) or east (ew) end at t * 22.5 degrees.
// Block geometry only takes cube rotations of -45..45 degrees, so plates within 45 degrees of
// upright are drawn as an upright plate turned by (angle - 90) instead.
// Signs follow the slope rules above: +a about x raises the south end, +a about z raises the east end.
const loopGeo = (axis, t) => {
  const angle = t * 22.5;
  const upright = angle > 45 && angle < 135;
  const a = upright ? angle - 90 : angle > 90 ? angle - 180 : angle;
  const len = 16 / Math.cos((a * Math.PI) / 180);
  const alongZ = axis === "ns";
  // Faces whose texture shows rails running along the face's v axis ("rail_v") or u axis ("rail_u").
  const face = (w, h, material_instance) => ({ uv: [0, 0], uv_size: [w, h], material_instance });
  const edge = (w, h) => ({ uv: [0, 14], uv_size: [w, h] });
  let cube;
  if (!upright) {
    const size = alongZ ? [16, 2, len] : [len, 2, 16];
    cube = {
      origin: [-size[0] / 2, 7, -size[2] / 2],
      size,
      uv: {
        up: face(16, 16, alongZ ? "rail_v" : "rail_u"),
        down: face(16, 16, alongZ ? "rail_v" : "rail_u"),
        north: edge(16, 2),
        south: edge(16, 2),
        east: edge(16, 2),
        west: edge(16, 2),
      },
    };
  } else {
    const size = alongZ ? [16, len, 2] : [2, len, 16];
    cube = {
      origin: [-size[0] / 2, 8 - len / 2, -size[2] / 2],
      size,
      uv: alongZ
        ? { north: face(16, 16, "rail_v"), south: face(16, 16, "rail_v"), east: edge(2, 16), west: edge(2, 16), up: edge(16, 2), down: edge(16, 2) }
        : { east: face(16, 16, "rail_v"), west: face(16, 16, "rail_v"), north: edge(2, 16), south: edge(2, 16), up: edge(2, 16), down: edge(2, 16) },
    };
  }
  cube.pivot = [0, 8, 0];
  cube.rotation = alongZ ? [a, 0, 0] : [0, 0, a];
  return {
    description: { identifier: `geometry.rc_loop_${axis}_${t}`, texture_width: 16, texture_height: 16 },
    bones: [{ name: "root", pivot: [0, 0, 0], cubes: [cube] }],
  };
};
const LOOP_AXES = ["ns", "ew"];
const LOOP_TILTS = [0, 1, 2, 3, 4, 5, 6, 7];
write(join(RP, "models/blocks/rc_loop.geo.json"), {
  format_version: "1.12.0",
  "minecraft:geometry": LOOP_AXES.flatMap((axis) => LOOP_TILTS.map((t) => loopGeo(axis, t))),
});
const loopMaterials = {
  "*": { texture: "rc_rail_side", render_method: "alpha_test" },
  rail_v: { texture: "rc_rail_ns", render_method: "alpha_test" },
  rail_u: { texture: "rc_rail_ew", render_method: "alpha_test" },
};
write(join(BP, "blocks/rail_loop.json"), {
  format_version: BLOCK_FORMAT,
  "minecraft:block": {
    description: {
      identifier: "rc:rail_loop",
      menu_category: { category: "none" },
      states: { "rc:axis": LOOP_AXES, "rc:tilt": { values: { min: 0, max: 7 } } },
    },
    components: {
      "minecraft:geometry": "geometry.rc_loop_ns_0",
      "minecraft:material_instances": loopMaterials,
      "minecraft:collision_box": false,
      "minecraft:selection_box": { origin: [-8, 0, -8], size: [16, 16, 16] },
      ...commonBuilt,
    },
    permutations: LOOP_AXES.flatMap((axis) =>
      LOOP_TILTS.map((t) => ({
        condition: `q.block_state('rc:axis') == '${axis}' && q.block_state('rc:tilt') == ${t}`,
        components: { "minecraft:geometry": `geometry.rc_loop_${axis}_${t}` },
      })),
    ),
  },
});

// Support post
const support = new Canvas(16, 16);
support.fill([120, 120, 128]);
for (let y = 0; y < 16; y += 4) support.fill([95, 95, 102], 0, y, 16, 1);
saveTexture("support", support);
write(join(RP, "models/blocks/rc_support.geo.json"), {
  format_version: "1.12.0",
  "minecraft:geometry": [
    {
      description: { identifier: "geometry.rc_support", texture_width: 16, texture_height: 16 },
      bones: [{ name: "root", pivot: [0, 0, 0], cubes: [{ origin: [-2, 0, -2], size: [4, 16, 4], uv: [0, 0] }] }],
    },
  ],
});
write(join(BP, "blocks/support.json"), {
  format_version: BLOCK_FORMAT,
  "minecraft:block": {
    description: { identifier: "rc:support", menu_category: { category: "none" } },
    components: {
      "minecraft:geometry": "geometry.rc_support",
      "minecraft:material_instances": { "*": { texture: "rc_support", render_method: "opaque" } },
      "minecraft:collision_box": { origin: [-2, 0, -2], size: [4, 16, 4] },
      "minecraft:selection_box": { origin: [-2, 0, -2], size: [4, 16, 4] },
      ...commonBuilt,
    },
  },
});

// Station
const stationTop = new Canvas(16, 16);
for (let y = 0; y < 16; y++)
  for (let x = 0; x < 16; x++) stationTop.set(x, y, (x + y) % 8 < 4 ? [250, 200, 40] : [30, 30, 30]);
stationTop.fill([235, 235, 235], 4, 4, 8, 8);
// "S"
for (const [x, y] of [[6,5],[7,5],[8,5],[9,5],[5,6],[6,7],[7,7],[8,7],[9,8],[9,9],[5,10],[6,10],[7,10],[8,10]]) stationTop.set(x, y, [176, 46, 38]);
saveTexture("station_top", stationTop);
const stationSide = new Canvas(16, 16);
stationSide.fill([176, 46, 38]);
stationSide.fill([235, 235, 235], 3, 3, 10, 6);
stationSide.fill([60, 60, 70], 4, 4, 8, 4);
stationSide.fill([250, 200, 40], 0, 14, 16, 2);
saveTexture("station_side", stationSide);
write(join(BP, "blocks/station.json"), {
  format_version: BLOCK_FORMAT,
  "minecraft:block": {
    description: { identifier: "rc:station", menu_category: { category: "construction" } },
    components: {
      "minecraft:geometry": "minecraft:geometry.full_block",
      "minecraft:material_instances": {
        "*": { texture: "rc_station_side", render_method: "opaque" },
        up: { texture: "rc_station_top", render_method: "opaque" },
        down: { texture: "rc_station_side", render_method: "opaque" },
      },
      "minecraft:destructible_by_mining": { seconds_to_destroy: 0.5 },
      "minecraft:destructible_by_explosion": { explosion_resistance: 6 },
      "minecraft:light_emission": 6,
      "minecraft:map_color": "#b02e26",
      "minecraft:display_name": "tile.rc:station.name",
    },
  },
});

write(join(BP, "loot_tables/empty.json"), { pools: [] });

// ---------- atlas ----------
write(join(RP, "textures/terrain_texture.json"), {
  resource_pack_name: "rollercoaster",
  texture_name: "atlas.terrain",
  padding: 8,
  num_mip_levels: 4,
  texture_data: Object.fromEntries(Object.entries(textures).map(([k, v]) => [`rc_${k}`, { textures: v }])),
});

write(
  join(RP, "blocks.json"),
  {
    format_version: [1, 1, 0],
    "rc:track": { sound: "metal" },
    "rc:up": { sound: "metal" },
    "rc:down": { sound: "metal" },
    "rc:booster": { sound: "metal" },
    "rc:loop": { sound: "metal" },
    "rc:rail_loop": { sound: "metal" },
    "rc:station": { sound: "stone" },
    "rc:rail": { sound: "metal" },
    "rc:rail_slope": { sound: "metal" },
    "rc:support": { sound: "metal" },
  },
);

// ---------- cart texture ----------
const cart = new Canvas(128, 64);
cart.fill([176, 46, 38]);
cart.fill([250, 200, 40], 0, 0, 128, 3);
cart.fill([60, 60, 70], 0, 32, 128, 32);
// Solid colour patches for the drawn rider (hidden-rider view): skin, shirt, hair, trousers.
cart.fill([226, 172, 132], 112, 48, 4, 4);
cart.fill([60, 120, 200], 116, 48, 4, 4);
cart.fill([90, 60, 30], 120, 48, 4, 4);
cart.fill([50, 50, 110], 124, 48, 4, 4);
const ent = join(RP, "textures/entity/rc_cart.png");
write(ent, cart.png());

console.log(`Generated ${Object.keys(textures).length} block textures.`);
