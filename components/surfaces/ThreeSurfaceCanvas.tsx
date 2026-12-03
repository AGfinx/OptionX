'use client';

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type {
  LiveOptionQuote,
  SurfaceConfig,
  SurfaceGridData,
} from '@/lib/schemas/cockpit';

type Props = {
  grid: SurfaceGridData;
  config: SurfaceConfig;
  selectedOption: LiveOptionQuote | undefined;
  resetNonce: number;
};

export default function ThreeSurfaceCanvas({
  grid,
  config,
  selectedOption,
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

    const gridHelper = new THREE.GridHelper(2.4, 12, 0x30363d, 0x1e242d);
    gridHelper.position.y = -0.35;
    scene.add(gridHelper);

    scene.add(new THREE.AmbientLight(0xffffff, 0.85));
    const dirLight = new THREE.DirectionalLight(0x00e5ff, 0.7);
    dirLight.position.set(2, 4, 2);
    scene.add(dirLight);

    const { nx, ny, kAxis, tAxis, sigmaFlat, classFlat, observedPoints } = grid;
    const vertCount = nx * ny;
    const positions = new Float32Array(vertCount * 3);
    const colors = new Float32Array(vertCount * 3);
    const indices: number[] = [];

    const kSpan = Math.max(config.kMax - config.kMin, 0.01);
    const tSpan = Math.max(config.tMax - config.tMin, 0.01);

    let minSig = Infinity;
    let maxSig = -Infinity;
    for (let i = 0; i < sigmaFlat.length; i++) {
      const s = sigmaFlat[i];
      if (s !== undefined && Number.isFinite(s)) {
        if (s < minSig) minSig = s;
        if (s > maxSig) maxSig = s;
      }
    }
    if (!Number.isFinite(minSig)) {
      minSig = 0.3;
      maxSig = 1.0;
    }
    const sigSpan = Math.max(maxSig - minSig, 0.05);

    for (let j = 0; j < ny; j++) {
      const tVal = tAxis[j] ?? config.tMin;
      const zCoord = ((tVal - config.tMin) / tSpan - 0.5) * 2.0;
      for (let i = 0; i < nx; i++) {
        const kVal = kAxis[i] ?? config.kMin;
        const xCoord = ((kVal - config.kMin) / kSpan - 0.5) * 2.2;
        const idx = j * nx + i;
        const sigma = sigmaFlat[idx];
        const cls = classFlat[idx] ?? 0;

        const valid = sigma !== undefined && Number.isFinite(sigma) && cls !== 0;
        const normSig = valid ? (sigma - minSig) / sigSpan : 0;
        const yCoord = valid ? -0.25 + normSig * 1.15 : -0.35;

        positions[idx * 3] = xCoord;
        positions[idx * 3 + 1] = yCoord;
        positions[idx * 3 + 2] = zCoord;

        // Visual distinction: OBSERVED=bright cyan, INTERPOLATED=teal, EXTRAPOLATED=amber
        const col =
          cls === 1
            ? new THREE.Color('#00E5FF')
            : cls === 2
              ? new THREE.Color('#138DA3')
              : cls === 3
                ? new THREE.Color('#B27B16')
                : new THREE.Color('#1C222B');
        colors[idx * 3] = col.r;
        colors[idx * 3 + 1] = col.g;
        colors[idx * 3 + 2] = col.b;
      }
    }

    // Only connect triangles where all 3 vertices are non-MISSING
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i;
        const b = a + 1;
        const c = (j + 1) * nx + i;
        const d = c + 1;
        if (classFlat[a] !== 0 && classFlat[b] !== 0 && classFlat[c] !== 0) {
          indices.push(a, c, b);
        }
        if (classFlat[b] !== 0 && classFlat[c] !== 0 && classFlat[d] !== 0) {
          indices.push(b, c, d);
        }
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    if (indices.length > 0) geometry.computeVertexNormals();

    const surfaceMat = new THREE.MeshPhongMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: config.opacity,
      shininess: 30,
    });
    scene.add(new THREE.Mesh(geometry, surfaceMat));

    if (config.wireframe && indices.length > 0) {
      const wireMat = new THREE.MeshBasicMaterial({
        color: 0x00e5ff,
        wireframe: true,
        transparent: true,
        opacity: 0.22,
      });
      scene.add(new THREE.Mesh(geometry, wireMat));
    }

    // Real Deribit Observed Markers
    if (config.showReferences) {
      const sphereGeo = new THREE.SphereGeometry(0.025, 10, 10);
      const markerMat = new THREE.MeshBasicMaterial({ color: 0x00c853 });
      for (const obs of observedPoints.slice(0, 180)) {
        if (
          obs.k < config.kMin ||
          obs.k > config.kMax ||
          obs.t < config.tMin ||
          obs.t > config.tMax
        ) {
          continue;
        }
        const x = ((obs.k - config.kMin) / kSpan - 0.5) * 2.2;
        const z = ((obs.t - config.tMin) / tSpan - 0.5) * 2.0;
        const normSig = (obs.iv - minSig) / sigSpan;
        const y = -0.25 + normSig * 1.15;

        const marker = new THREE.Mesh(sphereGeo, markerMat);
        marker.position.set(x, y + 0.015, z);
        scene.add(marker);
      }
    }

    // Selected Option Highlight
    if (
      selectedOption &&
      selectedOption.underlying === config.underlyingFilter &&
      selectedOption.logMoneyness !== undefined &&
      selectedOption.impliedVolatility !== undefined
    ) {
      const x = ((selectedOption.logMoneyness - config.kMin) / kSpan - 0.5) * 2.2;
      const z = ((selectedOption.maturityYears - config.tMin) / tSpan - 0.5) * 2.0;
      const normSig = (selectedOption.impliedVolatility - minSig) / sigSpan;
      const y = -0.25 + normSig * 1.15;

      const selectedMesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.05, 14, 14),
        new THREE.MeshBasicMaterial({ color: 0x00e5ff })
      );
      selectedMesh.position.set(x, y + 0.03, z);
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
  }, [grid, config, selectedOption]);

  if (webglFailed) {
    return (
      <div
        role="img"
        aria-label="Observed Deribit market IV surface fallback"
        className="h-[340px] rounded border border-[var(--border)] bg-[var(--bg-base)] p-4 flex flex-col justify-between text-xs font-mono-num"
      >
        <div className="text-[var(--amber-warning)]">
          WebGL context unavailable — showing real observed market IV coverage summary.
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="rounded border border-[var(--border)] p-2">
            Observed Cells: {grid.observedCount}
          </div>
          <div className="rounded border border-[var(--border)] p-2">
            Interpolated Cells: {grid.interpolatedCount}
          </div>
          <div className="rounded border border-[var(--border)] p-2">
            Extrapolated Cells: {grid.extrapolatedCount}
          </div>
          <div className="rounded border border-[var(--border)] p-2">
            Missing Cells: {grid.missingCount}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative rounded border border-[var(--border)] bg-[var(--bg-base)] overflow-hidden">
      <div
        ref={containerRef}
        className="w-full h-[340px]"
        aria-label="Interactive 3D Deribit Market Implied Volatility Surface"
      />
      <div className="pointer-events-none absolute top-2 left-2 rounded border border-[var(--border)] bg-[var(--bg-base)]/85 px-2 py-1 text-[10px] font-mono-num space-y-0.5">
        <div className="text-[var(--cyan-hyperiv)]">
          X: k = log(K/F) [{config.kMin.toFixed(2)}, {config.kMax.toFixed(2)}]
        </div>
        <div className="text-[var(--text-primary)]">
          Y: t (Maturity) [{config.tMin.toFixed(2)}y, {config.tMax.toFixed(2)}y]
        </div>
        <div className="text-[var(--amber-warning)]">Z: Deribit Market IV</div>
      </div>
      <div className="pointer-events-none absolute bottom-2 left-2 rounded border border-[var(--border)] bg-[var(--bg-base)]/85 px-2 py-1 text-[10px] font-mono-num flex flex-wrap items-center gap-3">
        <span className="text-[#00E5FF]">■ Observed</span>
        <span className="text-[#138DA3]">■ Interpolated</span>
        <span className="text-[#B27B16]">■ Extrapolated</span>
        <span className="text-[var(--green-profit)]">● Deribit Quote</span>
      </div>
      <div className="pointer-events-none absolute bottom-2 right-2 rounded border border-[var(--border)] bg-[var(--bg-base)]/85 px-2 py-1 text-[10px] font-mono-num text-[var(--text-muted)]">
        Orbit: Drag · Pan: Right-Drag · Zoom: Wheel · Reset: R
      </div>
    </div>
  );
}
