"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer, useGLTF } from "@react-three/drei";
import { easing } from "maath";
import { Suspense, memo, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { type Rest, evaluate } from "./evaluate";
import { type Timeline, explodeParts } from "./timeline";
import type { StoryLook } from "./look";
import { testMode } from "./env";

export type SceneProps = {
  progress: React.RefObject<number>;
  timeline: Timeline;
  look: StoryLook;
  anchors?: React.RefObject<HTMLElement | null>;
  onReady?: () => void;
  // The browser dropped the WebGL context (memory pressure); the stills take over.
  onLost?: () => void;
  // Progress change notifications; used to wake the demand frameloop in tests.
  subscribe?: (fn: (p: number) => void) => () => void;
};

type Rig = {
  objs: Map<string, THREE.Object3D>;
  rest: Rest;
  glow: THREE.MeshStandardMaterial[];
  highlight: Map<string, THREE.MeshStandardMaterial[]>;
  base: Map<THREE.MeshStandardMaterial, number>;
  // Bounding sphere of each part in its own frame, for camera fitting.
  bounds: Map<string, THREE.Sphere>;
};

// R3F 9.8 still creates a THREE.Clock; drop only that deprecation notice.
THREE.setConsoleFunction((type, message, ...params) => {
  if (message.startsWith("THREE.Clock: This module has been deprecated"))
    return;
  console[type](message, ...params);
});

const cherry = new THREE.Color("#4a0600");
const hot = new THREE.Color();
const hl = new THREE.Color();
const tq = new THREE.Quaternion();
const tv = new THREE.Vector3();
const tv2 = new THREE.Vector3();
const target = new THREE.Vector3();
const proj = new THREE.Vector3();

// Test signals: parts with a sampled vertex outside the canvas, and the screen box of all visible parts (0..1, y down).
function partsReport(r: Rig, cam: THREE.Camera) {
  const out: string[] = [];
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [name, o] of r.objs) {
    if (!o.visible) continue;
    let hit = false;
    o.traverse((c) => {
      const mesh = c as THREE.Mesh;
      if (!mesh.isMesh) return;
      const pos = mesh.geometry.getAttribute("position");
      const step = Math.max(1, Math.floor(pos.count / 1500));
      for (let i = 0; i < pos.count; i += step) {
        proj.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        proj.project(cam);
        hit ||= Math.abs(proj.x) > 1 || Math.abs(proj.y) > 1;
        const x = (proj.x + 1) / 2;
        const y = (1 - proj.y) / 2;
        b[0] = Math.min(b[0], x);
        b[1] = Math.min(b[1], y);
        b[2] = Math.max(b[2], x);
        b[3] = Math.max(b[3], y);
      }
    });
    if (hit) out.push(name);
  }
  return { clipped: out.join(","), box: b.map((v) => v.toFixed(4)).join(",") };
}

// The GLTF scene is cached across mounts: originals live in userData.
function buildRig(scene: THREE.Object3D, highlightParts?: string[]): Rig {
  const objs = new Map<string, THREE.Object3D>();
  const rest: Rest = {};
  for (const name of Object.keys(explodeParts)) {
    const o = scene.getObjectByName(name);
    if (!o) continue;
    objs.set(name, o);
    o.userData.rest ??= {
      position: o.position.toArray(),
      quaternion: o.quaternion.toArray(),
    };
    rest[name] = o.userData.rest;
    if (explodeParts[name].hidden) o.visible = false;
  }
  // Highlightable parts get their own material so the tint stays local.
  const highlight = new Map<string, THREE.MeshStandardMaterial[]>();
  for (const name of highlightParts ?? [
    "pad_outer",
    "pad_outer_worn",
    "pad_inner",
  ]) {
    const mats: THREE.MeshStandardMaterial[] = [];
    objs.get(name)?.traverse((c) => {
      const mesh = c as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (!mesh.userData.ownMaterial) {
        mesh.material = (mesh.material as THREE.MeshStandardMaterial).clone();
        mesh.userData.ownMaterial = true;
      }
      mats.push(mesh.material as THREE.MeshStandardMaterial);
    });
    if (mats.length) highlight.set(name, mats);
  }
  const glow: THREE.MeshStandardMaterial[] = [];
  const base = new Map<THREE.MeshStandardMaterial, number>();
  scene.traverse((o) => {
    const m = (o as THREE.Mesh).material as
      THREE.MeshStandardMaterial | undefined;
    if (!m?.isMeshStandardMaterial) return;
    m.userData.baseEnv ??= m.envMapIntensity;
    base.set(m, m.userData.baseEnv);
    if (m.emissiveMap && !glow.includes(m)) glow.push(m);
  });
  scene.updateMatrixWorld(true);
  const bounds = new Map<string, THREE.Sphere>();
  const inv = new THREE.Matrix4();
  const m = new THREE.Matrix4();
  for (const [name, o] of objs) {
    let sphere: THREE.Sphere | null = null;
    inv.copy(o.matrixWorld).invert();
    o.traverse((c) => {
      const mesh = c as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.computeBoundingSphere();
      // Mesh space to the part's frame, keeping the part's own scale.
      m.makeScale(o.scale.x, o.scale.y, o.scale.z)
        .multiply(inv)
        .multiply(mesh.matrixWorld);
      const sp = mesh.geometry.boundingSphere!.clone().applyMatrix4(m);
      sphere = sphere ? sphere.union(sp) : sp;
    });
    if (sphere) bounds.set(name, sphere);
  }
  return { objs, rest, glow, highlight, base, bounds };
}

type Frame = {
  r: Rig;
  g: THREE.Group;
  cam: THREE.PerspectiveCamera;
  size: { width: number; height: number };
  timeline: Timeline;
  look: StoryLook;
  progress: number;
  anchors: HTMLElement | null | undefined;
  mem: Mem;
  onReady?: () => void;
  dt: number;
  elapsed: number;
  test: boolean;
};

type Mem = { first: boolean; glow: number; drawn: number };

const fwd = new THREE.Vector3();
const right = new THREE.Vector3();
const upv = new THREE.Vector3();
const ctr = new THREE.Vector3();
const pq = new THREE.Quaternion();
const mq = new THREE.Quaternion();
const Y = new THREE.Vector3(0, 1, 0);

function fitDistance(
  r: Rig,
  s: ReturnType<typeof evaluate>,
  t: THREE.Vector3,
  offset: THREE.Vector3,
  fov: number,
  aspect: number,
) {
  const margin = 0.92;
  const tanV = Math.tan(THREE.MathUtils.degToRad(fov) / 2) * margin;
  const tanH = tanV * aspect;
  fwd.copy(offset).negate().normalize();
  right.crossVectors(fwd, Y).normalize();
  upv.crossVectors(right, fwd);
  mq.set(...s.model.quaternion);
  let need = 0;
  for (const [name, sp] of r.bounds) {
    const ps = s.parts[name];
    if (!ps?.visible) continue;
    pq.set(...ps.quaternion);
    ctr
      .copy(sp.center)
      .applyQuaternion(pq)
      .add(tv2.set(...ps.position))
      .applyQuaternion(mq)
      .add(tv2.set(...s.model.position))
      .sub(t);
    const z = ctr.dot(fwd);
    const x = Math.abs(ctr.dot(right));
    const y = Math.abs(ctr.dot(upv));
    const dx = (x + sp.radius * Math.sqrt(1 + tanH * tanH)) / tanH - z;
    const dy = (y + sp.radius * Math.sqrt(1 + tanV * tanV)) / tanV - z;
    need = Math.max(need, dx, dy);
  }
  return need;
}

function frame({
  r,
  g,
  cam,
  size,
  timeline,
  look,
  progress,
  anchors,
  mem,
  onReady,
  dt,
  elapsed,
  test,
}: Frame) {
  const s = evaluate(timeline, progress, r.rest);
  // Tests snap to the pure state so every frame is final.
  const snap = mem.first || test;
  const k = look.smoothing ?? 0.16;
  const d = Math.min(dt, 1 / 20);

  for (const [name, o] of r.objs) {
    const ps = s.parts[name];
    o.visible = ps.visible;
    tq.set(...ps.quaternion);
    if (snap) {
      o.position.set(...ps.position);
      o.quaternion.copy(tq);
    } else {
      easing.damp3(o.position, ps.position, k, d);
      easing.dampQ(o.quaternion, tq, k, d);
    }
  }

  // Idle drift so the scene never looks frozen.
  const t = elapsed;
  const drift = test ? 0 : (look.drift ?? 1);
  tq.set(...s.model.quaternion);
  if (snap) g.quaternion.copy(tq);
  else easing.dampQ(g.quaternion, tq, k, d);
  g.rotateY(Math.sin(t * 0.35) * 0.05 * drift);
  g.rotateX(Math.sin(t * 0.27) * 0.015 * drift);
  g.position.set(
    s.model.position[0],
    s.model.position[1] + Math.sin(t * 0.6) * 0.003 * drift,
    s.model.position[2],
  );

  // Camera: spherical keys, pulled back on portrait screens.
  const aspect = size.width / Math.max(1, size.height);
  const pull = 1 + Math.max(0, 1 - aspect) * (look.portraitPull ?? 0);
  tv.set(...s.camera.position).sub(target.set(...s.camera.target));
  tv.multiplyScalar(pull);
  // Pull back just enough that every visible part fits; a pure function of progress and aspect.
  const dist = Math.max(
    tv.length(),
    fitDistance(r, s, target, tv, s.camera.fov, aspect),
  );
  tv.setLength(dist).add(target);
  if (snap) {
    cam.position.copy(tv);
    cam.userData.target = target.clone();
    cam.fov = s.camera.fov;
  } else {
    easing.damp3(cam.position, tv, k * 1.2, d);
    easing.damp3(cam.userData.target, target, k * 1.2, d);
    easing.damp(cam, "fov", s.camera.fov, k * 1.2, d);
  }
  cam.lookAt(cam.userData.target);
  cam.updateProjectionMatrix();

  // Heat: cherry red to the look's hot colour.
  mem.glow = snap ? s.glow : THREE.MathUtils.damp(mem.glow, s.glow, 8, d);
  hot.set(look.glowColor);
  for (const [m, b] of r.base) m.envMapIntensity = b * s.light;
  // Hot iron loses its grey sheen; darkening it keeps the glow red, not salmon.
  const quench = 1 - (look.glowDarken ?? 0.8) * Math.min(1, mem.glow * 1.3);
  for (const m of r.glow) {
    m.userData.baseColor ??= m.color.clone();
    m.color.copy(m.userData.baseColor).multiplyScalar(quench);
    m.envMapIntensity = (r.base.get(m) ?? 1) * s.light * quench;
    m.emissive.lerpColors(cherry, hot, Math.min(1, mem.glow * 1.15));
    m.emissiveIntensity = mem.glow * look.glowStrength;
  }

  hl.set(look.highlightColor);
  for (const [name, mats] of r.highlight) {
    const a = s.highlight.part === name ? s.highlight.amount : 0;
    for (const m of mats) {
      m.emissive.copy(hl);
      const to = a * (look.highlightStrength ?? 0.1);
      m.emissiveIntensity = snap
        ? to
        : THREE.MathUtils.damp(m.emissiveIntensity, to, 8, d);
    }
  }

  // Screen anchors for HTML labels: --ax/--ay in px of the canvas.
  const root = anchors;
  if (root) {
    root.querySelectorAll<HTMLElement>("[data-anchor]").forEach((el) => {
      const o = r.objs.get(el.dataset.anchor!);
      if (!o) {
        el.dataset.shown = "false";
        return;
      }
      proj.set(0, 0, 0);
      const off = el.dataset.offset?.split(",").map(Number);
      if (off?.length === 3) proj.set(off[0], off[1], off[2]);
      o.localToWorld(proj).project(cam);
      const x = ((proj.x + 1) / 2) * size.width;
      const y = ((1 - proj.y) / 2) * size.height;
      el.style.setProperty("--ax", `${x.toFixed(1)}px`);
      el.style.setProperty("--ay", `${y.toFixed(1)}px`);
      el.dataset.side = x > size.width * 0.55 ? "left" : "right";
      el.dataset.shown = o.visible ? "true" : "false";
    });
  }

  if (snap) {
    mem.first = false;
    onReady?.();
  }
}

function Model(props: SceneProps) {
  const { progress, timeline, look, anchors, onReady, subscribe } = props;
  const { scene } = useGLTF("/models/brake/brake.glb", false, true);
  const group = useRef<THREE.Group>(null);
  const rig = useRef<Rig | null>(null);
  const mem = useRef<Mem>({ first: true, glow: 0, drawn: -1 });
  const test = testMode();
  const invalidate = useThree((st) => st.invalidate);
  const gl = useThree((st) => st.gl);
  useEffect(() => subscribe?.(() => invalidate()), [subscribe, invalidate]);

  useEffect(() => {
    rig.current = buildRig(scene, look.highlightParts);
    mem.current.first = true;
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, invalidate]);

  useFrame((state, dt) => {
    const r = rig.current;
    const g = group.current;
    if (!r || !g) return;
    const p = progress.current ?? 0;
    // Test signal: the previous frame drew this progress, so the canvas is final.
    if (test) {
      const box = gl.domElement.closest<HTMLElement>("[data-brake-scene]");
      if (mem.current.drawn === p && box) {
        const rep = partsReport(r, state.camera);
        box.dataset.clipped = rep.clipped;
        box.dataset.partsBox = rep.box;
        box.dataset.settled = p.toFixed(4);
      } else invalidate();
      mem.current.drawn = p;
    }
    frame({
      r,
      g,
      cam: state.camera as THREE.PerspectiveCamera,
      size: state.size,
      timeline,
      look,
      progress: p,
      anchors: anchors?.current,
      mem: mem.current,
      onReady,
      dt,
      elapsed: state.clock.elapsedTime,
      test,
    });
  });

  return (
    <group ref={group}>
      <primitive object={scene} />
    </group>
  );
}

// Memoized: new Lightformers make drei's Environment recapture its cube and rebuild the PMREM (seconds without a GPU).
const Lights = memo(function Lights({ look }: { look: StoryLook }) {
  const night = look.light === "night";
  return (
    <>
      <Environment
        files={look.envFile ?? "/brake-story/studio.hdr"}
        environmentIntensity={look.envIntensity ?? 1}
        environmentRotation={[0, look.envRotation ?? 0, 0]}
        resolution={256}
      >
        <Lightformer
          form="rect"
          intensity={night ? 2.4 : 1.6}
          position={[-2.2, 1.6, 2.4]}
          scale={[2.2, 1.4, 1]}
          target={[0, 0, 0]}
          color={night ? "#ffe9d6" : "#ffffff"}
        />
        <Lightformer
          form="rect"
          intensity={night ? 1.4 : 1}
          position={[2.4, 0.8, -1.2]}
          scale={[0.6, 2.4, 1]}
          target={[0, 0, 0]}
          color={night ? "#dfe7ff" : "#ffffff"}
        />
        {/* Bounce card: what the machined rotor face mirrors from the hero camera. */}
        <Lightformer
          form="rect"
          intensity={look.bounce ?? 0.35}
          position={[1.8, -0.9, 2.2]}
          scale={[3.2, 1.8, 1]}
          target={[0, 0, 0]}
        />
        {/* Its mirror, for the end of the orbit on the other side. */}
        <Lightformer
          form="rect"
          intensity={(look.bounce ?? 0.35) * 0.8}
          position={[-1.8, -0.9, 2.2]}
          scale={[3.2, 1.8, 1]}
          target={[0, 0, 0]}
        />
      </Environment>
      <directionalLight
        position={[-1.2, 1.4, 1.6]}
        intensity={look.keyLight ?? 1.4}
        color={night ? "#fff1e2" : "#ffffff"}
      />
    </>
  );
});

export default function BrakeScene(props: SceneProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), {
      rootMargin: "120px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const c = props.timeline.camera[0];
  const test = testMode();
  return (
    <div ref={wrap} className="absolute inset-0" data-brake-scene>
      <Canvas
        frameloop={!visible ? "never" : test ? "demand" : "always"}
        dpr={test ? 1 : [1, 1.75]}
        camera={{ position: c.position, fov: c.fov, near: 0.01, far: 30 }}
        gl={{
          antialias: true,
          alpha: true,
          powerPreference: "high-performance",
        }}
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.AgXToneMapping;
          gl.toneMappingExposure = props.look.exposure ?? 1;
          gl.outputColorSpace = THREE.SRGBColorSpace;
          gl.domElement.addEventListener(
            "webglcontextlost",
            () => props.onLost?.(),
            { once: true },
          );
        }}
        style={{ background: "transparent" }}
      >
        <Lights look={props.look} />
        <Suspense fallback={null}>
          <Model {...props} />
        </Suspense>
      </Canvas>
    </div>
  );
}
