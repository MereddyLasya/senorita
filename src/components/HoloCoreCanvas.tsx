import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  GestureType,
  HologramMode,
  HologramPalette,
  WorkspaceModule,
} from '../types/jarvis';

interface HoloCoreCanvasProps {
  activeModule: WorkspaceModule;
  hologramMode: HologramMode;
  palette?: HologramPalette;
  gesture: GestureType;
  handCoords: { x: number; y: number } | null;
  isListening: boolean;
  isSpeaking: boolean;
  explosionFactor?: number;
  wireframeOnly?: boolean;
  resetSignal?: number;
}

const PALETTE_HEX: Record<HologramPalette, { primary: number; secondary: number; accent: number }> = {
  cyan: { primary: 0x06b6d4, secondary: 0x38bdf8, accent: 0xf59e0b },
  amber: { primary: 0xf59e0b, secondary: 0xfbbf24, accent: 0x38bdf8 },
  emerald: { primary: 0x10b981, secondary: 0x34d399, accent: 0x06b6d4 },
};

export function HoloCoreCanvas({
  activeModule,
  hologramMode,
  palette = 'cyan',
  gesture,
  handCoords,
  isListening,
  isSpeaking,
  explosionFactor = 0,
  wireframeOnly = false,
  resetSignal = 0,
}: HoloCoreCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const stateRef = useRef({
    activeModule,
    hologramMode,
    palette,
    gesture,
    handCoords,
    isListening,
    isSpeaking,
    explosionFactor,
    wireframeOnly,
  });
  stateRef.current = {
    activeModule,
    hologramMode,
    palette,
    gesture,
    handCoords,
    isListening,
    isSpeaking,
    explosionFactor,
    wireframeOnly,
  };

  const resetCamRef = useRef<() => void>(() => {});

  useEffect(() => {
    resetCamRef.current();
  }, [resetSignal]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setContextLost(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(renderer.domElement);

    const canvasEl = renderer.domElement;
    const onLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onRestored = () => setContextLost(false);
    canvasEl.addEventListener('webglcontextlost', onLost);
    canvasEl.addEventListener('webglcontextrestored', onRestored);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      45,
      container.clientWidth / Math.max(container.clientHeight, 1),
      0.1,
      100
    );
    camera.position.set(0, 0, 5.6);

    // Three-point studio lighting
    const keyLight = new THREE.DirectionalLight(0xfef3c7, 1.4);
    keyLight.position.set(4, 5, 4);
    scene.add(keyLight);

    const fillLight = new THREE.AmbientLight(0x06b6d4, 0.85);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.8);
    rimLight.position.set(-5, -3, -4);
    scene.add(rimLight);

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    // =========================================================================
    // MODE 1: ARC REACTOR CORE
    // =========================================================================
    const arcGroup = new THREE.Group();
    rootGroup.add(arcGroup);

    const arcCoreMat = new THREE.MeshPhysicalMaterial({
      color: 0x06b6d4,
      emissive: 0x0891b2,
      emissiveIntensity: 0.75,
      roughness: 0.25,
      metalness: 0.6,
      wireframe: true,
      transparent: true,
      opacity: 0.8,
    });
    const arcCoreMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.68, 2), arcCoreMat);
    arcGroup.add(arcCoreMesh);

    const arcNucleusMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.9,
      roughness: 0.2,
      metalness: 0.85,
    });
    const arcNucleus = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 1), arcNucleusMat);
    arcGroup.add(arcNucleus);

    const arcLatticeMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0.26,
    });
    const arcLattice = new THREE.Mesh(new THREE.IcosahedronGeometry(1.22, 1), arcLatticeMat);
    arcGroup.add(arcLattice);

    const ring1Mat = new THREE.MeshBasicMaterial({ color: 0x06b6d4, transparent: true, opacity: 0.75 });
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(1.48, 0.016, 16, 120), ring1Mat);
    ring1.rotation.x = Math.PI / 3;
    arcGroup.add(ring1);

    const ring2Mat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.6 });
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(1.74, 0.013, 16, 120), ring2Mat);
    ring2.rotation.y = Math.PI / 4;
    arcGroup.add(ring2);

    const ring3Mat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.35 });
    const ring3 = new THREE.Mesh(new THREE.TorusGeometry(1.98, 0.009, 12, 120), ring3Mat);
    ring3.rotation.x = -Math.PI / 5;
    ring3.rotation.y = Math.PI / 6;
    arcGroup.add(ring3);

    const particleCount = 680;
    const basePositions = new Float32Array(particleCount * 3);
    const positions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / particleCount);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const radius = 1.52 + (i % 7) * 0.08;
      const x = radius * Math.sin(phi) * Math.cos(theta);
      const y = radius * Math.sin(phi) * Math.sin(theta);
      const z = radius * Math.cos(phi);
      basePositions[i * 3] = x;
      basePositions[i * 3 + 1] = y;
      basePositions[i * 3 + 2] = z;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
    }
    const arcParticleGeo = new THREE.BufferGeometry();
    arcParticleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const arcParticleMat = new THREE.PointsMaterial({
      color: 0x67e8f9,
      size: 0.028,
      transparent: true,
      opacity: 0.72,
    });
    arcGroup.add(new THREE.Points(arcParticleGeo, arcParticleMat));

    // =========================================================================
    // MODE 2: NEURAL SYNAPSE MESH
    // =========================================================================
    const neuralGroup = new THREE.Group();
    rootGroup.add(neuralGroup);

    const nodeCount = 54;
    const nodeBaseDirs: THREE.Vector3[] = [];
    const nodeMeshes: THREE.Mesh[] = [];
    const nodeGeo = new THREE.SphereGeometry(0.045, 10, 10);
    const nodePrimaryMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const nodeAccentMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });

    for (let i = 0; i < nodeCount; i++) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / nodeCount);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const r = 0.65 + ((i * 13) % 10) * 0.11;
      const dir = new THREE.Vector3(
        Math.sin(phi) * Math.cos(theta),
        Math.sin(phi) * Math.sin(theta),
        Math.cos(phi)
      );
      nodeBaseDirs.push(dir.clone().multiplyScalar(r));
      const m = new THREE.Mesh(nodeGeo, i % 6 === 0 ? nodeAccentMat : nodePrimaryMat);
      m.position.copy(dir.clone().multiplyScalar(r));
      neuralGroup.add(m);
      nodeMeshes.push(m);
    }

    const edgePairs: Array<[number, number]> = [];
    for (let i = 0; i < nodeCount; i++) {
      for (let j = i + 1; j < nodeCount; j++) {
        if (nodeBaseDirs[i].distanceTo(nodeBaseDirs[j]) < 1.05) {
          edgePairs.push([i, j]);
        }
      }
    }
    const edgePositions = new Float32Array(edgePairs.length * 6);
    const edgeGeo = new THREE.BufferGeometry();
    edgeGeo.setAttribute('position', new THREE.BufferAttribute(edgePositions, 3));
    const edgeMat = new THREE.LineBasicMaterial({
      color: 0x06b6d4,
      transparent: true,
      opacity: 0.36,
    });
    const edgeLines = new THREE.LineSegments(edgeGeo, edgeMat);
    neuralGroup.add(edgeLines);

    const neuralHalo = new THREE.Mesh(
      new THREE.SphereGeometry(1.9, 18, 12),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        wireframe: true,
        transparent: true,
        opacity: 0.1,
      })
    );
    neuralGroup.add(neuralHalo);

    // =========================================================================
    // MODE 3: CAD BLUEPRINT ASSEMBLY (EXPLODABLE SUB-ASSEMBLIES)
    // =========================================================================
    const cadGroup = new THREE.Group();
    rootGroup.add(cadGroup);

    const cadParts: Array<{ mesh: THREE.Object3D; offset: THREE.Vector3 }> = [];
    const cadWireMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0891b2,
      emissiveIntensity: 0.45,
      wireframe: true,
      transparent: true,
      opacity: 0.85,
    });
    const cadAccentMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xb45309,
      emissiveIntensity: 0.55,
      metalness: 0.7,
      roughness: 0.3,
      wireframe: false,
    });

    // Central turbine cylinder
    const turbine = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.1, 16, 1, true), cadWireMat);
    cadGroup.add(turbine);
    cadParts.push({ mesh: turbine, offset: new THREE.Vector3(0, 0, 0) });

    // Top & bottom thruster caps
    const topCap = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.55, 0.38, 12), cadAccentMat);
    topCap.position.set(0, 0.78, 0);
    cadGroup.add(topCap);
    cadParts.push({ mesh: topCap, offset: new THREE.Vector3(0, 0.9, 0) });

    const botCap = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.32, 0.38, 12), cadAccentMat);
    botCap.position.set(0, -0.78, 0);
    cadGroup.add(botCap);
    cadParts.push({ mesh: botCap, offset: new THREE.Vector3(0, -0.9, 0) });

    // 4 Articulated Chassis Armor Plates (explode radially)
    for (let i = 0; i < 4; i++) {
      const angle = (i * Math.PI) / 2;
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.95, 0.14), cadWireMat);
      const dir = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
      plate.position.copy(dir.clone().multiplyScalar(0.85));
      plate.rotation.y = -angle + Math.PI / 2;
      cadGroup.add(plate);
      cadParts.push({ mesh: plate, offset: dir.multiplyScalar(1.05) });
    }

    // Outer CAD bounding reference cage
    const cadCage = new THREE.Mesh(
      new THREE.BoxGeometry(2.5, 2.5, 2.5),
      new THREE.MeshBasicMaterial({
        color: 0x06b6d4,
        wireframe: true,
        transparent: true,
        opacity: 0.16,
      })
    );
    cadGroup.add(cadCage);

    // =========================================================================
    // MODE 4: TACTICAL TELEMETRY GLOBE
    // =========================================================================
    const globeGroup = new THREE.Group();
    rootGroup.add(globeGroup);

    const globeMat = new THREE.MeshBasicMaterial({
      color: 0x06b6d4,
      wireframe: true,
      transparent: true,
      opacity: 0.42,
    });
    const globeSphere = new THREE.Mesh(new THREE.SphereGeometry(1.32, 24, 16), globeMat);
    globeGroup.add(globeSphere);

    const innerGlobe = new THREE.Mesh(
      new THREE.SphereGeometry(1.26, 20, 14),
      new THREE.MeshStandardMaterial({
        color: 0x082f49,
        roughness: 0.6,
        metalness: 0.4,
        transparent: true,
        opacity: 0.65,
      })
    );
    globeGroup.add(innerGlobe);

    const orbitRingA = new THREE.Mesh(
      new THREE.TorusGeometry(1.68, 0.012, 12, 100),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.65 })
    );
    orbitRingA.rotation.x = Math.PI / 2.6;
    orbitRingA.rotation.y = 0.4;
    globeGroup.add(orbitRingA);

    const orbitRingB = new THREE.Mesh(
      new THREE.TorusGeometry(1.85, 0.01, 12, 100),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.45 })
    );
    orbitRingB.rotation.x = -Math.PI / 3;
    orbitRingB.rotation.y = -0.6;
    globeGroup.add(orbitRingB);

    // Satellite nodes on orbits
    const sat1 = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.08, 0),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b })
    );
    orbitRingA.add(sat1);
    sat1.position.set(1.68, 0, 0);

    const sat2 = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.07, 0),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    orbitRingB.add(sat2);
    sat2.position.set(-1.85, 0, 0);

    // =========================================================================
    // MODE 5: HARMONIC AUDIO SPECTRUM MATRIX
    // =========================================================================
    const spectrumGroup = new THREE.Group();
    rootGroup.add(spectrumGroup);

    const barCount = 44;
    const spectrumBars: THREE.Mesh[] = [];
    const barMat = new THREE.MeshStandardMaterial({
      color: 0x06b6d4,
      emissive: 0x0891b2,
      emissiveIntensity: 0.65,
      metalness: 0.5,
      roughness: 0.3,
    });
    const barGeo = new THREE.BoxGeometry(0.075, 1, 0.075);

    for (let i = 0; i < barCount; i++) {
      const angle = (i / barCount) * Math.PI * 2;
      const bar = new THREE.Mesh(barGeo, barMat);
      bar.position.set(Math.cos(angle) * 1.45, 0, Math.sin(angle) * 1.45);
      bar.rotation.y = -angle;
      spectrumGroup.add(bar);
      spectrumBars.push(bar);
    }

    const spectrumCore = new THREE.Mesh(
      new THREE.TorusKnotGeometry(0.55, 0.12, 80, 12),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        wireframe: true,
        transparent: true,
        opacity: 0.55,
      })
    );
    spectrumGroup.add(spectrumCore);

    // Pointer interaction: drag orbit + wheel zoom
    let dragging = false;
    let prevPointer = { x: 0, y: 0 };
    let targetRotX = 0.15;
    let targetRotY = 0;
    let targetZoom = 5.6;

    resetCamRef.current = () => {
      targetRotX = 0.15;
      targetRotY = 0;
      targetZoom = 5.6;
    };

    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      prevPointer = { x: e.clientX, y: e.clientY };
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - prevPointer.x;
      const dy = e.clientY - prevPointer.y;
      targetRotY += dx * 0.008;
      targetRotX += dy * 0.008;
      prevPointer = { x: e.clientX, y: e.clientY };
    };
    const onPointerUp = () => {
      dragging = false;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      targetZoom = Math.max(3.2, Math.min(8.5, targetZoom + e.deltaY * 0.004));
    };

    canvasEl.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    canvasEl.addEventListener('wheel', onWheel, { passive: false });

    const resizeObserver = new ResizeObserver(() => {
      if (!container || !renderer) return;
      const w = container.clientWidth;
      const h = Math.max(container.clientHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    let animId = 0;
    let t = 0;
    let currentScale = 1;

    const animate = () => {
      animId = requestAnimationFrame(animate);
      const {
        hologramMode: mode,
        palette: palKey,
        gesture: g,
        handCoords: hc,
        isListening: listening,
        isSpeaking: speaking,
        explosionFactor: exp,
        wireframeOnly: wireOnly,
      } = stateRef.current;

      const pal = PALETTE_HEX[palKey];
      const speed = prefersReducedMotion ? 0.001 : speaking ? 0.024 : listening ? 0.017 : 0.008;
      t += speed;

      // Mode visibility
      arcGroup.visible = mode === 'arc_core';
      neuralGroup.visible = mode === 'neural_mesh';
      cadGroup.visible = mode === 'blueprint_cad';
      globeGroup.visible = mode === 'tactical_globe';
      spectrumGroup.visible = mode === 'audio_spectrum';

      // Dynamic palette update
      arcCoreMat.color.setHex(listening ? 0x22d3ee : pal.primary);
      arcLatticeMat.color.setHex(pal.secondary);
      ring1Mat.color.setHex(pal.primary);
      ring2Mat.color.setHex(pal.accent);
      ring3Mat.color.setHex(pal.secondary);
      arcParticleMat.color.setHex(pal.secondary);
      arcNucleusMat.color.setHex(g === 'fist' ? 0xf59e0b : pal.accent);

      nodePrimaryMat.color.setHex(pal.secondary);
      nodeAccentMat.color.setHex(pal.accent);
      edgeMat.color.setHex(pal.primary);

      cadWireMat.color.setHex(pal.secondary);
      cadWireMat.wireframe = wireOnly || true;
      cadAccentMat.wireframe = wireOnly;
      cadAccentMat.color.setHex(pal.accent);

      globeMat.color.setHex(pal.primary);
      barMat.color.setHex(listening ? 0x22d3ee : pal.primary);

      // Hand coordinate tracking
      if (hc) {
        targetRotY = (hc.x - 0.5) * 2.2;
        targetRotX = (hc.y - 0.5) * 1.4;
      }

      const combinedExplode = Math.min(1, exp + (g === 'open_palm' ? 0.65 : 0));
      const desiredScale =
        g === 'open_palm'
          ? 1.18
          : g === 'fist'
            ? 0.78
            : speaking
              ? 1.05 + Math.sin(t * 8) * 0.035
              : listening
                ? 1.03 + Math.sin(t * 5) * 0.02
                : 1;

      currentScale += (desiredScale - currentScale) * 0.08;
      rootGroup.scale.setScalar(currentScale);
      camera.position.z += (targetZoom - camera.position.z) * 0.08;

      rootGroup.rotation.y +=
        (targetRotY - rootGroup.rotation.y) * 0.06 + (prefersReducedMotion ? 0 : 0.0022);
      rootGroup.rotation.x += (targetRotX - rootGroup.rotation.x) * 0.06;

      // Animate active hologram mode
      if (mode === 'arc_core') {
        arcCoreMesh.rotation.y -= speed * 1.1;
        arcCoreMesh.rotation.x += speed * 0.5;
        arcNucleus.rotation.y += speed * 2.1;
        arcLattice.rotation.y += speed * 0.4;
        ring1.rotation.z += speed * 1.4;
        ring2.rotation.z -= speed * 1.1;
        ring3.rotation.x += speed * 0.7;

        const expansion = 1 + combinedExplode * 0.45 + (speaking ? Math.sin(t * 9) * 0.06 : 0);
        const posAttr = arcParticleGeo.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < particleCount; i++) {
          const wave = 1 + Math.sin(t * 2 + i * 0.1) * 0.025;
          posAttr.setXYZ(
            i,
            basePositions[i * 3] * expansion * wave,
            basePositions[i * 3 + 1] * expansion * wave,
            basePositions[i * 3 + 2] * expansion * wave
          );
        }
        posAttr.needsUpdate = true;
      } else if (mode === 'neural_mesh') {
        const spread = 1 + combinedExplode * 0.4;
        for (let i = 0; i < nodeCount; i++) {
          const pulse = 1 + Math.sin(t * 2.5 + i * 0.4) * 0.06;
          nodeMeshes[i].position.copy(nodeBaseDirs[i]).multiplyScalar(spread * pulse);
        }
        const ep = edgeGeo.getAttribute('position') as THREE.BufferAttribute;
        for (let k = 0; k < edgePairs.length; k++) {
          const [a, b] = edgePairs[k];
          const pA = nodeMeshes[a].position;
          const pB = nodeMeshes[b].position;
          ep.setXYZ(k * 2, pA.x, pA.y, pA.z);
          ep.setXYZ(k * 2 + 1, pB.x, pB.y, pB.z);
        }
        ep.needsUpdate = true;
        neuralHalo.rotation.y -= speed * 0.35;
      } else if (mode === 'blueprint_cad') {
        for (let i = 0; i < cadParts.length; i++) {
          const part = cadParts[i];
          const basePos =
            i === 1
              ? new THREE.Vector3(0, 0.78, 0)
              : i === 2
                ? new THREE.Vector3(0, -0.78, 0)
                : i >= 3
                  ? part.offset.clone().normalize().multiplyScalar(0.85)
                  : new THREE.Vector3(0, 0, 0);
          part.mesh.position.copy(basePos).addScaledVector(part.offset, combinedExplode);
        }
        cadCage.rotation.y += speed * 0.2;
      } else if (mode === 'tactical_globe') {
        globeSphere.rotation.y += speed * 0.6;
        innerGlobe.rotation.y += speed * 0.6;
        orbitRingA.rotation.z += speed * 1.25;
        orbitRingB.rotation.z -= speed * 0.95;
      } else if (mode === 'audio_spectrum') {
        const amp = speaking ? 1.45 : listening ? 1.15 : 0.55;
        for (let i = 0; i < barCount; i++) {
          const h =
            0.25 +
            Math.abs(Math.sin(t * 4.5 + i * 0.35) * Math.cos(t * 2.1 - i * 0.2)) * amp +
            combinedExplode * 0.4;
          spectrumBars[i].scale.y = h;
        }
        spectrumCore.rotation.y += speed * 1.1;
        spectrumCore.rotation.x += speed * 0.6;
      }

      renderer?.render(scene, camera);
    };

    animate();

    return () => {
      cancelAnimationFrame(animId);
      resizeObserver.disconnect();
      canvasEl.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      canvasEl.removeEventListener('wheel', onWheel);
      canvasEl.removeEventListener('webglcontextlost', onLost);
      canvasEl.removeEventListener('webglcontextrestored', onRestored);
      renderer?.dispose();
      if (canvasEl.parentNode === container) {
        container.removeChild(canvasEl);
      }
    };
  }, []);

  if (contextLost) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-[#060A12]">
        <div className="w-56 h-56 rounded-full border border-cyan-500/40 flex items-center justify-center">
          <div className="w-36 h-36 rounded-full border border-amber-500/40 flex items-center justify-center text-xs font-display tracking-wider text-cyan-300">
            HOLOGRAM STANDBY
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      className="w-full h-full cursor-grab active:cursor-grabbing"
      aria-label={`Interactive 3D Hologram (${hologramMode})`}
    />
  );
}
