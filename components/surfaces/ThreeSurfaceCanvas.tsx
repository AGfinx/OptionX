'use client';

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type {
  ReferenceContract,
  StraddlePosition,
  SurfaceConfig,
  SurfaceGridData,
} from '@/lib/schemas/cockpit';

type Props = {
  grid: SurfaceGridData;
  config: SurfaceConfig;
  references: ReferenceContract[];
  selectedPosition: StraddlePosition | undefined;
  resetNonce: number;
};

export default function ThreeSurfaceCanvas({
  grid,
  config,
  references,
  selectedPosition,
  resetNonce,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);

  useEffect(() => {
    if (cameraRef.current && controlsRef.current) {
      cameraRef.current.position.set(2.3, 1.85, 2.55);
      controlsRef.current.target.set(0, 0.25, 0);
      controlsRef.current.update();
    }
  }, [resetNonce]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setWebglFailed(true);
      return;
    }

    const width = Math.max(el.clientWidth, 320);
    const height = 340;
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    el.innerHTML = '';
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0B0E14');

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 50);
    camera.position.set(2.3, 1.85, 2.55);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 0.25, 0);
    controlsRef.current = controls;

    // Grid & subtle lighting
    const gridHelper = new THREE.GridHelper(2.4, 12, 0x30363d, 0x1e242d);
    gridHelper.position.y = -0.35;
    scene.add(gridHelper);

    const ambient = new THREE.AmbientLight(0xffffff, 0.85);
    scene.add(ambient);
    const dirLight = new THREE.DirectionalLight(0x00e5ff, 0.7);
    dirLight.position.set(2, 4, 2);
    scene.add(dirLight);

    // Build typed-array surface geometry
    // X = k = log(K/F) mapped to [-1.1, 1.1]
    // Z = t (time to maturity) mapped to [-1.0, 1.0]
    // Y (vertical height in Three.js) = sigma(k, t)
    const { nx, ny, kAxis, tAxis, sigmaFlat } = grid;
    const vertCount = nx * ny;
    const positions = new Float32Array(vertCount * 3);
    const colors = new Float32Array(vertCount * 3);
    const indices: number[] = [];

    const kSpan = Math.max(config.kMax - config.kMin, 0.01);
    const tSpan = Math.max(config.tMax - config.tMin, 0.01);

    let minSig = Infinity;
    let maxSig = -Infinity;
    for (let i = 0; i < sigmaFlat.length; i++) {
      const s = sigmaFlat[i] ?? 0.5;
      if (s < minSig) minSig = s;
      if (s > maxSig) maxSig = s;
    }
    const sigSpan = Math.max(maxSig - minSig, 0.05);

    for (let j = 0; j < ny; j++) {
      const tVal = tAxis[j] ?? config.tMin;
      const zCoord = ((tVal - config.tMin) / tSpan - 0.5) * 2.0;
      for (let i = 0; i < nx; i++) {
        const kVal = kAxis[i] ?? config.kMin;
        const xCoord = ((kVal - config.kMin) / kSpan - 0.5) * 2.2;
        const idx = j * nx + i;
        const sigma = sigmaFlat[idx] ?? 0.55;
        const normSig = (sigma - minSig) / sigSpan;
        const yCoord = -0.25 + normSig * 1.15;

        positions[idx * 3] = xCoord;
        positions[idx * 3 + 1] = yCoord;
        positions[idx * 3 + 2] = zCoord;

        // Cyan-to-amber gradient by IV height
        const cLow = new THREE.Color('#0B6B82');
        const cMid = new THREE.Color('#00E5FF');
        const cHigh = new THREE.Color('#FFB300');
        const col =
          normSig < 0.55
            ? cLow.lerp(cMid, normSig / 0.55)
            : cMid.lerp(cHigh, (normSig - 0.55) / 0.45);
        colors[idx * 3] = col.r;
        colors[idx * 3 + 1] = col.g;
        colors[idx * 3 + 2] = col.b;
      }
    }

    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i;
        const b = a + 1;
        const c = (j + 1) * nx + i;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();

    const surfaceMat = new THREE.MeshPhongMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: config.opacity,
      shininess: 35,
    });
    const mesh = new THREE.Mesh(geometry, surfaceMat);
    scene.add(mesh);

    if (config.wireframe) {
      const wireMat = new THREE.MeshBasicMaterial({
        color: 0x00e5ff,
        wireframe: true,
        transparent: true,
        opacity: 0.25,
      });
      scene.add(new THREE.Mesh(geometry, wireMat));
    }

    // 9-Reference Markers
    if (config.showReferences) {
      const sphereGeo = new THREE.SphereGeometry(0.036, 14, 14);
      for (const ref of references) {
        const x = ((ref.logMoneyness - config.kMin) / kSpan - 0.5) * 2.2;
        const z = ((ref.maturityYears - config.tMin) / tSpan - 0.5) * 2.0;
        const normSig = (ref.iv - minSig) / sigSpan;
        const y = -0.25 + normSig * 1.15;

        const matColor =
          ref.status === 'PRESENT'
            ? 0x00c853
            : ref.status === 'STALE'
              ? 0xffb300
              : 0xff1744;
        const marker = new THREE.Mesh(
          sphereGeo,
          new THREE.MeshBasicMaterial({ color: matColor })
        );
        marker.position.set(x, y + 0.02, z);
        scene.add(marker);
      }
    }

    // Highlight selected instrument marker
    if (selectedPosition) {
      const x = ((selectedPosition.logMoneyness - config.kMin) / kSpan - 0.5) * 2.2;
      const z = ((selectedPosition.maturityYears - config.tMin) / tSpan - 0.5) * 2.0;
      const normSig = (selectedPosition.iv - minSig) / sigSpan;
      const y = -0.25 + normSig * 1.15;

      const ringGeo = new THREE.SphereGeometry(0.056, 16, 16);
      const selectedMesh = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({ color: 0x00e5ff })
      );
      selectedMesh.position.set(x, y + 0.035, z);
      scene.add(selectedMesh);
    }

    let animId = 0;
    const renderLoop = () => {
      animId = requestAnimationFrame(renderLoop);
      controls.update();
      renderer.render(scene, camera);
    };
    renderLoop();

    const handleResize = () => {
      if (!el) return;
      const w = Math.max(el.clientWidth, 320);
      camera.aspect = w / height;
      camera.updateProjectionMatrix();
      renderer.setSize(w, height);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      cancelAnimationFrame(animId);
      controls.dispose();
      geometry.dispose();
      surfaceMat.dispose();
      renderer.dispose();
    };
  }, [grid, config, references, selectedPosition]);

  if (webglFailed) {
    return (
      <div
        role="img"
        aria-label="HyperIV 3D surface fallback projection"
        className="h-[340px] rounded border border-[var(--border)] bg-[var(--bg-base)] p-4 flex flex-col justify-between"
      >
        <div className="text-xs text-[var(--amber-warning)] font-mono-num">
          WebGL context unavailable in current browser environment — displaying accessible surface summary.
        </div>
        <div className="grid grid-cols-3 gap-2 text-xs font-mono-num">
          <div className="rounded border border-[var(--border)] p-2">
            <div className="text-[10px] text-[var(--text-muted)]">X Axis: k = log(K/F)</div>
            <div>
              {config.kMin.toFixed(2)} to {config.kMax.toFixed(2)}
            </div>
          </div>
          <div className="rounded border border-[var(--border)] p-2">
            <div className="text-[10px] text-[var(--text-muted)]">Y Axis: Maturity t</div>
            <div>
              {config.tMin.toFixed(2)}y to {config.tMax.toFixed(2)}y
            </div>
          </div>
          <div className="rounded border border-[var(--border)] p-2">
            <div className="text-[10px] text-[var(--text-muted)]">Z Axis: sigma(k,t)</div>
            <div>
              {(Math.min(...grid.sigmaFlat) * 100).toFixed(1)}% – {(Math.max(...grid.sigmaFlat) * 100).toFixed(1)}%
            </div>
          </div>
        </div>
        <div className="text-[11px] text-[var(--text-muted)]">
          Selected contract {selectedPosition?.symbol} mapped across {references.filter((r) => r.status === 'PRESENT').length}/9 active references.
        </div>
      </div>
    );
  }

  return (
    <div className="relative rounded border border-[var(--border)] bg-[var(--bg-base)] overflow-hidden">
      <div
        ref={containerRef}
        className="w-full h-[340px]"
        aria-label="Interactive 3D HyperIV Implied Volatility Surface. Drag to orbit, scroll to zoom, right-drag to pan."
      />
      {/* Axis & Legend HUD */}
      <div className="pointer-events-none absolute top-2 left-2 rounded border border-[var(--border)] bg-[var(--bg-base)]/85 px-2 py-1 text-[10px] font-mono-num space-y-0.5">
        <div className="text-[var(--cyan-hyperiv)]">X: k = log(K/F) [{config.kMin.toFixed(2)}, {config.kMax.toFixed(2)}]</div>
        <div className="text-[var(--text-primary)]">Y: t (Maturity) [{config.tMin.toFixed(2)}y, {config.tMax.toFixed(2)}y]</div>
        <div className="text-[var(--amber-warning)]">Z: sigma(k,t) Implied Vol</div>
      </div>
      <div className="pointer-events-none absolute bottom-2 left-2 rounded border border-[var(--border)] bg-[var(--bg-base)]/85 px-2 py-1 text-[10px] font-mono-num flex items-center gap-3">
        <span className="text-[var(--cyan-hyperiv)]">● Selected ({selectedPosition?.symbol})</span>
        <span className="text-[var(--green-profit)]">● Present Ref</span>
        <span className="text-[var(--amber-warning)]">● Stale Ref</span>
        <span className="text-[var(--red-risk)]">● Missing/Rejected</span>
      </div>
      <div className="pointer-events-none absolute bottom-2 right-2 rounded border border-[var(--border)] bg-[var(--bg-base)]/85 px-2 py-1 text-[10px] font-mono-num text-[var(--text-muted)]">
        Orbit: Drag · Pan: Right-Drag · Zoom: Wheel · Reset: R
      </div>
    </div>
  );
}
