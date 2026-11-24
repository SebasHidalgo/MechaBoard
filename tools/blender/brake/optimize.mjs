// Optimizes the raw Blender export into the web GLBs: node tools/blender/brake/optimize.mjs
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder, MeshoptSimplifier } from "meshoptimizer";

const CLI = join("node_modules", "@gltf-transform", "cli", "bin", "cli.js");
const RAW = "assets-src/bake/brake/brake_raw.glb";
const TMP = "assets-src/bake/brake/tmp";
const OUT = "public/models/brake";
const PARTS = [
  "rotor",
  "rotor_hat",
  "hub",
  "dust_shield",
  "caliper_bracket",
  "caliper_body",
  "piston_1",
  "piston_2",
  "pad_inner",
  "pad_outer",
  "pad_outer_worn",
  "slide_pin_1",
  "slide_pin_2",
  "pad_clip_1",
  "pad_clip_2",
  "brake_hose",
  "brake_hose_tab",
];

const TARGETS = [
  {
    file: "brake.glb",
    maxTris: 150_000,
    maxBytes: 4 * 1024 * 1024,
    simplify: null,
    texture: 2048,
    orm: null,
    emissive: 512,
    quality: 80,
    normalQuality: 88,
    level: "medium",
  },
  {
    file: "brake-mobile.glb",
    maxTris: 50_000,
    maxBytes: 1_000_000,
    // Per-part overrides: the rotor face is the hero, pistons and pins are small.
    simplify: {
      ratio: 0.3,
      error: 0.003,
      parts: {
        rotor: { ratio: 0.45 },
        piston_1: { error: 0.01 },
        piston_2: { error: 0.01 },
        slide_pin_1: { error: 0.01 },
        slide_pin_2: { error: 0.01 },
      },
    },
    texture: 1024,
    orm: 512,
    emissive: 256,
    quality: 68,
    normalQuality: 78,
    level: "high",
  },
];

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder });

function cli(cmd, input, output, ...args) {
  execFileSync(process.execPath, [CLI, cmd, input, output, ...args], {
    stdio: ["ignore", "ignore", "inherit"],
  });
}

async function prepare(path) {
  await MeshoptDecoder.ready;
  const doc = await io.read(RAW);
  for (const m of doc.getRoot().listMaterials()) {
    if (m.getEmissiveTexture()) m.setEmissiveFactor([0, 0, 0]);
  }
  await io.write(path, doc);
}

// Weighs normals and UVs too, so baked textures stay put on the simplified faces.
async function simplify(input, output, spec) {
  await MeshoptSimplifier.ready;
  const doc = await io.read(input);
  const done = new Set();
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh || done.has(mesh)) continue;
    done.add(mesh);
    const { ratio, error } = { ...spec, ...spec.parts[node.getName()] };
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute("POSITION").getArray();
      const nrm = prim.getAttribute("NORMAL").getArray();
      const uv = prim.getAttribute("TEXCOORD_0").getArray();
      const count = pos.length / 3;
      const attrs = new Float32Array(count * 5);
      for (let v = 0; v < count; v++) {
        attrs.set(nrm.subarray(v * 3, v * 3 + 3), v * 5);
        attrs.set(uv.subarray(v * 2, v * 2 + 2), v * 5 + 3);
      }
      const src = prim.getIndices();
      const indices = new Uint32Array(src.getArray());
      const [dst] = MeshoptSimplifier.simplifyWithAttributes(
        indices,
        pos,
        3,
        attrs,
        5,
        [0.5, 0.5, 0.5, 2, 2],
        null,
        Math.floor((indices.length * ratio) / 3) * 3,
        error,
      );
      const [remap, unique] = MeshoptSimplifier.compactMesh(dst);
      for (const semantic of prim.listSemantics()) {
        const old = prim.getAttribute(semantic);
        const from = old.getArray();
        const k = old.getElementSize();
        const to = new from.constructor(unique * k);
        for (let v = 0; v < remap.length; v++) {
          if (remap[v] !== 0xffffffff)
            to.set(from.subarray(v * k, v * k + k), remap[v] * k);
        }
        prim.setAttribute(semantic, old.clone().setArray(to));
        if (old.listParents().length === 1) old.dispose();
      }
      prim.setIndices(
        src.clone().setArray(unique <= 65534 ? new Uint16Array(dst) : dst),
      );
      if (src.listParents().length === 1) src.dispose();
    }
  }
  await io.write(output, doc);
}

async function verify(path, target) {
  const doc = await io.read(path);
  const root = doc.getRoot();
  const nodes = root.listNodes().filter((n) => n.getMesh());
  const names = nodes.map((n) => n.getName()).sort();
  const missing = PARTS.filter((p) => !names.includes(p));
  let total = 0;
  const perPart = {};
  for (const n of nodes) {
    let tris = 0;
    for (const prim of n.getMesh().listPrimitives()) {
      const idx = prim.getIndices();
      tris +=
        (idx ? idx.getCount() : prim.getAttribute("POSITION").getCount()) / 3;
    }
    perPart[n.getName()] = tris;
    total += tris;
  }
  const bytes = statSync(path).size;
  const rotorMat = root.listMaterials().find((m) => m.getEmissiveTexture());
  const glowNodes = nodes
    .filter((n) =>
      n
        .getMesh()
        .listPrimitives()
        .some((p) => p.getMaterial()?.getEmissiveTexture()),
    )
    .map((n) => n.getName());
  return {
    file: target.file,
    bytes,
    mb: +(bytes / 1024 / 1024).toFixed(2),
    triangles: total,
    perPart,
    textures: root
      .listTextures()
      .map(
        (t) => `${t.getName()} ${t.getMimeType()} ${t.getSize()?.join("x")}`,
      ),
    emissiveFactor: rotorMat?.getEmissiveFactor(),
    materials: root.listMaterials().map((m) => m.getName()),
    glowNodes,
    missing,
    ok:
      missing.length === 0 &&
      glowNodes.join() === "rotor" &&
      total <= target.maxTris &&
      bytes <= target.maxBytes,
  };
}

async function build(target) {
  rmSync(TMP, { recursive: true, force: true });
  mkdirSync(TMP, { recursive: true });
  const step = (i) => join(TMP, `${target.file}.${i}.glb`);
  await prepare(step(0));
  cli("dedup", step(0), step(1));
  cli("prune", step(1), step(2));
  cli("weld", step(2), step(3));
  let cur = step(3);
  if (target.simplify) {
    await simplify(cur, step(4), target.simplify);
    cur = step(4);
  }
  cli(
    "resize",
    cur,
    step(5),
    "--pattern",
    "rotor_emissive*",
    "--width",
    `${target.emissive}`,
    "--height",
    `${target.emissive}`,
  );
  cur = step(5);
  if (target.orm) {
    cli(
      "resize",
      cur,
      step("5o"),
      "--pattern",
      "*_orm",
      "--width",
      `${target.orm}`,
      "--height",
      `${target.orm}`,
    );
    cur = step("5o");
  }
  cli(
    "resize",
    cur,
    step(6),
    "--width",
    `${target.texture}`,
    "--height",
    `${target.texture}`,
  );
  cli(
    "webp",
    step(6),
    step(7),
    "--slots",
    "normalTexture",
    "--quality",
    `${target.normalQuality}`,
  );
  cli(
    "webp",
    step(7),
    step(8),
    "--formats",
    "png",
    "--quality",
    `${target.quality}`,
  );
  cli("meshopt", step(8), step(9), "--level", target.level);
  mkdirSync(OUT, { recursive: true });
  copyFileSync(step(9), join(OUT, target.file));
  return verify(join(OUT, target.file), target);
}

const reports = [];
for (const t of TARGETS) reports.push(await build(t));
rmSync(TMP, { recursive: true, force: true });
console.log(JSON.stringify(reports, null, 2));
if (reports.some((r) => !r.ok)) process.exit(1);
