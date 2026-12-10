"use client";
/**
 * Three.js postcard: a two-sided card that turns over. Used for the landing-page
 * preview and the booth's shared reveal. Lazy-loads Three.js, caps pixel ratio on
 * phones, disposes everything on unmount, and falls back to a 2D crossfade when
 * WebGL is unavailable or the visitor prefers reduced motion.
 */
import { useEffect, useRef, useState } from "react";
import { loadThree, webglAvailable } from "@/lib/booth/effects";

type Props = {
  front: HTMLCanvasElement | null;
  back: HTMLCanvasElement | null;
  flipped: boolean;
  hearts?: boolean;
  tilt?: boolean;
  /** Accessible description of what is currently visible. */
  description: string;
  className?: string;
};

export function PostcardFlip3D({ front, back, flipped, hearts = false, tilt = true, description, className = "" }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const flippedRef = useRef(flipped);
  const texRef = useRef<{ setFront: (c: HTMLCanvasElement | null) => void; setBack: (c: HTMLCanvasElement | null) => void } | null>(null);
  const [mode, setMode] = useState<"3d" | "2d" | null>(null);
  const aspect = front ? front.width / front.height : 1.5;

  useEffect(() => { flippedRef.current = flipped; }, [flipped]);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- capability detection must run in the browser
    setMode(webglAvailable() && !reduced ? "3d" : "2d");
  }, []);

  useEffect(() => {
    if (mode !== "3d") return;
    let disposed = false;
    let cleanup = () => {};
    (async () => {
      const THREE = await loadThree();
      const canvas = canvasRef.current;
      const wrap = wrapRef.current;
      if (disposed || !canvas || !wrap) return;
      const mobile = window.matchMedia("(max-width: 768px)").matches;
      const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.setClearColor(0x000000, 0);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
      camera.position.set(0, 0, 6.2);
      scene.add(new THREE.AmbientLight(0xffffff, 1.6));
      const key = new THREE.DirectionalLight(0xfff3e6, 2.4);
      key.position.set(-2, 3, 4);
      scene.add(key);
      const rim = new THREE.DirectionalLight(0xfbe1da, 1.2);
      rim.position.set(3, -1, -3);
      scene.add(rim);

      const W = 2.4, H = W / aspect;
      const makeTex = (c: HTMLCanvasElement | null) => {
        if (!c) return null;
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = renderer.capabilities.getMaxAnisotropy();
        return t;
      };
      // Unlit faces keep the paper and ink colours exact; depth comes from motion and perspective.
      const frontMat = new THREE.MeshBasicMaterial({ color: 0xffffff, map: makeTex(front) });
      const backMat = new THREE.MeshBasicMaterial({ color: 0xffffff, map: makeTex(back) });
      const edgeMat = new THREE.MeshStandardMaterial({ color: 0xead7cf, roughness: 0.9 });
      const card = new THREE.Group();
      const geo = new THREE.PlaneGeometry(W, H);
      const frontMesh = new THREE.Mesh(geo, frontMat);
      frontMesh.position.z = 0.011;
      const backMesh = new THREE.Mesh(geo, backMat);
      backMesh.rotation.y = Math.PI;
      backMesh.position.z = -0.011;
      const edgeGeo = new THREE.BoxGeometry(W, H, 0.02);
      const edge = new THREE.Mesh(edgeGeo, edgeMat);
      card.add(edge, frontMesh, backMesh);
      scene.add(card);

      texRef.current = {
        setFront: (c) => { frontMat.map?.dispose(); frontMat.map = makeTex(c); frontMat.needsUpdate = true; },
        setBack: (c) => { backMat.map?.dispose(); backMat.map = makeTex(c); backMat.needsUpdate = true; },
      };

      // Floating hearts around the card edges (decorative).
      const heartMeshes: { m: import("three").Mesh; base: import("three").Vector3; phase: number }[] = [];
      let heartGeo: import("three").ExtrudeGeometry | null = null;
      const heartMat = new THREE.MeshStandardMaterial({ color: 0xb31936, roughness: 0.35, metalness: 0.1 });
      if (hearts) {
        const s = new THREE.Shape();
        s.moveTo(0, -0.9);
        s.bezierCurveTo(-0.2, -0.7, -1, -0.25, -1, 0.25);
        s.bezierCurveTo(-1, 0.75, -0.35, 0.95, 0, 0.5);
        s.bezierCurveTo(0.35, 0.95, 1, 0.75, 1, 0.25);
        s.bezierCurveTo(1, -0.25, 0.2, -0.7, 0, -0.9);
        heartGeo = new THREE.ExtrudeGeometry(s, { depth: 0.35, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.1, bevelSegments: 4, curveSegments: 18 });
        heartGeo.center();
        const spots: [number, number, number, number][] = [[-1.02, 0.56, 0.5, 0.09], [1.04, -0.5, 0.6, 0.1], [0.98, 0.6, 0.3, 0.065], [-1.0, -0.52, 0.35, 0.075], [0.08, 0.66, 0.55, 0.05]];
        spots.forEach(([x, y, z, sc], i) => {
          const m = new THREE.Mesh(heartGeo!, heartMat);
          m.scale.setScalar(sc);
          m.position.set(x, y, z);
          scene.add(m);
          heartMeshes.push({ m, base: new THREE.Vector3(x, y, z), phase: i * 1.3 });
        });
      }

      const pointer = { x: 0, y: 0 };
      const onMove = (e: PointerEvent) => {
        const r = wrap.getBoundingClientRect();
        pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
        pointer.y = ((e.clientY - r.top) / r.height) * 2 - 1;
      };
      const onLeave = () => { pointer.x = 0; pointer.y = 0; };
      if (tilt) { wrap.addEventListener("pointermove", onMove); wrap.addEventListener("pointerleave", onLeave); }

      const resize = () => {
        const w = wrap.clientWidth, h = wrap.clientHeight;
        if (!w || !h) return;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        // Fit the card (plus a margin) inside the view.
        const FIT = 1.14;
        const fitH = (H * FIT) / (2 * Math.tan((camera.fov * Math.PI) / 360));
        const fitW = (W * FIT) / (2 * Math.tan((camera.fov * Math.PI) / 360) * camera.aspect);
        camera.position.z = Math.max(fitH, fitW);
        camera.updateProjectionMatrix();
      };
      const ro = new ResizeObserver(resize);
      ro.observe(wrap);
      resize();

      let rotY = flippedRef.current ? Math.PI : 0;
      let raf = 0;
      let visible = true;
      const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
      io.observe(wrap);
      const timer = new THREE.Timer();
      const loop = (now?: number) => {
        raf = requestAnimationFrame(loop);
        timer.update(now);
        if (!visible) return;
        const t = timer.getElapsed();
        const target = flippedRef.current ? Math.PI : 0;
        rotY += (target - rotY) * 0.085;
        card.rotation.y = rotY + pointer.x * 0.18;
        card.rotation.x = -pointer.y * 0.12 + Math.sin(t * 0.9) * 0.03;
        card.position.y = Math.sin(t * 0.8) * 0.04;
        // A little lift mid-flip.
        card.position.z = Math.sin(Math.min(Math.PI, Math.abs(rotY - target) * 2)) * 0.25;
        heartMeshes.forEach(({ m, base, phase }) => {
          m.position.set(base.x, base.y + Math.sin(t * 1.1 + phase) * 0.08, base.z);
          m.rotation.y = Math.sin(t * 0.7 + phase) * 0.6;
        });
        renderer.render(scene, camera);
      };
      loop();

      cleanup = () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
        io.disconnect();
        wrap.removeEventListener("pointermove", onMove);
        wrap.removeEventListener("pointerleave", onLeave);
        frontMat.map?.dispose(); backMat.map?.dispose();
        [frontMat, backMat, edgeMat, heartMat].forEach((m) => m.dispose());
        [geo, edgeGeo].forEach((g) => g.dispose());
        heartGeo?.dispose();
        scene.clear();
        renderer.dispose();
        texRef.current = null;
      };
    })().catch(() => setMode("2d"));
    return () => { disposed = true; cleanup(); };
    // Textures are swapped via texRef below; rebuilding the scene is not needed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, hearts, tilt, aspect]);

  useEffect(() => { texRef.current?.setFront(front); }, [front]);
  useEffect(() => { texRef.current?.setBack(back); }, [back]);

  return (
    <div ref={wrapRef} className={`relative ${className}`} style={{ aspectRatio: `${aspect}` }}>
      <p className="sr-only" aria-live="polite">{description}</p>
      {mode === "3d" && <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-hidden="true" />}
      {mode === "2d" && <Flat2D front={front} back={back} flipped={flipped} />}
    </div>
  );
}

function Flat2D({ front, back, flipped }: { front: HTMLCanvasElement | null; back: HTMLCanvasElement | null; flipped: boolean }) {
  const [urls, setUrls] = useState<{ f: string | null; b: string | null }>({ f: null, b: null });
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- derived from canvases that only exist client-side
    setUrls({ f: front?.toDataURL("image/png") ?? null, b: back?.toDataURL("image/png") ?? null });
  }, [front, back]);
  return (
    <div className="absolute inset-[6%] grid">
      {urls.f && <img src={urls.f} alt="" className={`col-start-1 row-start-1 h-full w-full rounded-xl object-contain shadow-xl transition-opacity duration-500 ${flipped ? "opacity-0" : "opacity-100"}`} />}
      {urls.b && <img src={urls.b} alt="" className={`col-start-1 row-start-1 h-full w-full rounded-xl object-contain shadow-xl transition-opacity duration-500 ${flipped ? "opacity-100" : "opacity-0"}`} />}
    </div>
  );
}
