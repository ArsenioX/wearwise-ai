"use client";

import React, { useRef, useEffect, useMemo } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls, RoundedBox, ContactShadows } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";
import type { GarmentItem, GarmentPattern } from "@/context/WardrobeContext";

export type StudioLightingMode = "terang" | "hangat";
export type AvatarSilhouette = "Pria" | "Wanita";
export type AvatarPosture = "Ramping" | "Proporsional" | "Berisi";

export interface AvatarOutfitProps {
  atasan: GarmentItem | null;
  bawahan: GarmentItem | null;
  outer: GarmentItem | null;
  alasKaki: GarmentItem | null;
  aksesoris: GarmentItem | null;
  siluet: AvatarSilhouette;
  postur: AvatarPosture;
  lightingMode: StudioLightingMode;
  autoRotate: boolean;
  resetTrigger: number;
}

function createFabricCanvasTexture(
  hex: string,
  motif: GarmentPattern
): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = hex || "#CBD5E1";
  ctx.fillRect(0, 0, 128, 128);

  const clean = (hex || "#CBD5E1").replace("#", "");
  const r = parseInt(clean.slice(0, 2) || "cb", 16);
  const g = parseInt(clean.slice(2, 4) || "d5", 16);
  const b = parseInt(clean.slice(4, 6) || "e1", 16);
  const isLight = 0.2126 * r + 0.7152 * g + 0.0722 * b > 155;

  const linePrimary = isLight
    ? "rgba(15, 23, 42, 0.22)"
    : "rgba(248, 250, 252, 0.24)";
  const lineSecondary = isLight
    ? "rgba(15, 81, 50, 0.16)"
    : "rgba(245, 158, 11, 0.20)";

  if (motif === "Garis") {
    ctx.fillStyle = linePrimary;
    for (let x = 0; x < 128; x += 24) {
      ctx.fillRect(x, 0, 5, 128);
    }
    ctx.fillStyle = lineSecondary;
    for (let x = 12; x < 128; x += 24) {
      ctx.fillRect(x, 0, 2, 128);
    }
  } else if (motif === "Kotak-kotak") {
    ctx.fillStyle = linePrimary;
    for (let i = 0; i < 128; i += 32) {
      ctx.fillRect(i, 0, 5, 128);
      ctx.fillRect(0, i, 128, 5);
    }
    ctx.fillStyle = lineSecondary;
    for (let i = 16; i < 128; i += 32) {
      ctx.fillRect(i, 0, 2, 128);
      ctx.fillRect(0, i, 128, 2);
    }
  } else {
    ctx.fillStyle = isLight
      ? "rgba(15, 23, 42, 0.035)"
      : "rgba(255, 255, 255, 0.035)";
    for (let y = 0; y < 128; y += 8) {
      ctx.fillRect(0, y, 128, 2);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 2);
  texture.needsUpdate = true;
  return texture;
}

function useGarmentMaterialProps(item: GarmentItem | null, fallbackHex: string) {
  const hex = item?.warnaHex || fallbackHex;
  const motif: GarmentPattern = item?.motif || "Polos";

  const texture = useMemo(
    () => createFabricCanvasTexture(hex, motif),
    [hex, motif]
  );

  useEffect(() => {
    return () => {
      if (texture) texture.dispose();
    };
  }, [texture]);

  return {
    color: texture ? "#FFFFFF" : hex,
    map: texture ?? undefined,
  };
}

function CameraController({
  resetTrigger,
  autoRotate,
}: {
  resetTrigger: number;
  autoRotate: boolean;
}) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);

  useEffect(() => {
    if (controlsRef.current) {
      controlsRef.current.reset();
    }
  }, [resetTrigger]);

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      target={[0, 0.06, 0]}
      minDistance={2.35}
      maxDistance={5.8}
      minPolarAngle={Math.PI * 0.18}
      maxPolarAngle={Math.PI * 0.54}
      enablePan={false}
      autoRotate={autoRotate}
      autoRotateSpeed={1.2}
    />
  );
}

/**
 * Minimalist Fitting Studio Environment:
 * Smooth stage floor, raised fitting podium, and tall thin-framed standing mirror behind the avatar.
 */
function FittingStudioEnvironment({ isWarm }: { isWarm: boolean }) {
  return (
    <group>
      {/* Seamless Studio Floor Plane */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -1.31, 0]}
        receiveShadow
      >
        <circleGeometry args={[7.5, 64]} />
        <meshStandardMaterial
          color={isWarm ? "#DDD7CC" : "#DADFE5"}
          roughness={0.88}
          metalness={0.02}
        />
      </mesh>

      {/* Low-Profile Circular Fitting Podium */}
      <group position={[0, -1.26, 0]}>
        <mesh receiveShadow>
          <cylinderGeometry args={[0.92, 0.98, 0.1, 56]} />
          <meshStandardMaterial
            color={isWarm ? "#F7F4EE" : "#F8FAFC"}
            roughness={0.42}
            metalness={0.04}
          />
        </mesh>
        <mesh position={[0, 0.052, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.85, 0.89, 56]} />
          <meshStandardMaterial color="#0F5132" roughness={0.4} />
        </mesh>
      </group>

      {/* Tall Thin-Framed Minimalist Boutique Standing Mirror */}
      <group position={[0, 0.08, -0.92]} rotation={[-0.035, 0, 0]}>
        {/* Outer Thin Architectural Frame */}
        <RoundedBox
          args={[1.32, 2.72, 0.042]}
          radius={0.04}
          smoothness={4}
          castShadow
          receiveShadow
        >
          <meshStandardMaterial
            color="#334155"
            roughness={0.38}
            metalness={0.28}
          />
        </RoundedBox>

        {/* Subtle Inner Frame Mat */}
        <mesh position={[0, 0, 0.016]}>
          <planeGeometry args={[1.24, 2.64]} />
          <meshStandardMaterial color="#CBD5E1" roughness={0.5} />
        </mesh>

        {/* Reflective Studio Mirror Glass Surface */}
        <mesh position={[0, 0, 0.022]} receiveShadow>
          <planeGeometry args={[1.19, 2.59]} />
          <meshStandardMaterial
            color={isWarm ? "#F4F1EA" : "#EEF2F6"}
            roughness={0.14}
            metalness={0.34}
          />
        </mesh>

        {/* Subtle Diagonal Mirror Sheen Highlight */}
        <mesh position={[-0.18, 0.25, 0.024]} rotation={[0, 0, -0.42]}>
          <planeGeometry args={[0.16, 1.9]} />
          <meshBasicMaterial color="#FFFFFF" transparent opacity={0.22} />
        </mesh>
        <mesh position={[0.02, 0.18, 0.024]} rotation={[0, 0, -0.42]}>
          <planeGeometry args={[0.05, 1.7]} />
          <meshBasicMaterial color="#FFFFFF" transparent opacity={0.16} />
        </mesh>
      </group>
    </group>
  );
}

function ProceduralMannequin({
  atasan,
  bawahan,
  outer,
  alasKaki,
  aksesoris,
  siluet,
  postur,
}: Omit<AvatarOutfitProps, "lightingMode" | "autoRotate" | "resetTrigger">) {
  const mannequinSkin = "#DFD5CA";
  const mannequinJoint = "#CFC2B4";

  const topMat = useGarmentMaterialProps(atasan, "#FFFFFF");
  const bottomMat = useGarmentMaterialProps(bawahan, "#1E293B");
  const outerMat = useGarmentMaterialProps(outer, "#1E3A8A");
  const shoeMat = useGarmentMaterialProps(alasKaki, "#F8FAFC");

  // Generic proportion multipliers for Siluet (Pria | Wanita) & Postur (Ramping | Proporsional | Berisi)
  const isWanita = siluet === "Wanita";
  const wScale =
    postur === "Ramping" ? 0.88 : postur === "Berisi" ? 1.15 : 1.0;
  const dScale =
    postur === "Ramping" ? 0.88 : postur === "Berisi" ? 1.16 : 1.0;
  const limbScale =
    postur === "Ramping" ? 0.9 : postur === "Berisi" ? 1.1 : 1.0;

  const shoulderMul = isWanita ? 0.88 : 1.04;
  const waistMul = isWanita ? 0.78 : 0.95;
  const hipMul = isWanita ? 1.05 : 0.98;
  const headScale = isWanita ? 0.95 : 1.0;
  const heightScale = isWanita ? 0.97 : 1.01;

  const chestW = 0.56 * shoulderMul * wScale;
  const waistW = 0.52 * waistMul * wScale;
  const torsoD = 0.28 * dScale;
  const hipW = 0.5 * hipMul * wScale;
  const hipD = 0.265 * dScale;

  const armOffsetX = chestW / 2 + 0.072 * limbScale;
  const legOffsetX = Math.max(0.115, hipW * 0.265);

  const topName = (atasan?.nama || "").toLowerCase();
  const isShortSleeveTop =
    !outer &&
    (topName.includes("kaos") ||
      topName.includes("t-shirt") ||
      topName.includes("oversized"));

  const outerName = (outer?.nama || "").toLowerCase();
  const isBlazerOuter =
    outerName.includes("blazer") || outerName.includes("jas");
  const isHoodieOuter =
    outerName.includes("hoodie") || outerName.includes("fleece");

  const shoeName = (alasKaki?.nama || "").toLowerCase();
  const isFormalShoe =
    (alasKaki?.formalitas ?? 2) >= 4 ||
    shoeName.includes("pantofel") ||
    shoeName.includes("loafer") ||
    shoeName.includes("derby");

  const glassesHex = aksesoris?.warnaHex || "#0F172A";

  return (
    <group
      position={[0, -1.21 * (1 - heightScale) - 0.04, 0]}
      scale={[1, heightScale, 1]}
    >
      {/* ================= HEAD & NECK ================= */}
      <group position={[0, 1.18, 0]} scale={[headScale, headScale, headScale]}>
        <mesh castShadow scale={[0.9, 1.08, 0.94]}>
          <sphereGeometry args={[0.21, 32, 32]} />
          <meshStandardMaterial color={mannequinSkin} roughness={0.55} />
        </mesh>
        <mesh position={[0, -0.23, -0.01]} castShadow>
          <cylinderGeometry
            args={[
              isWanita ? 0.068 : 0.076,
              isWanita ? 0.08 : 0.088,
              0.16,
              24,
            ]}
          />
          <meshStandardMaterial color={mannequinJoint} roughness={0.6} />
        </mesh>

        {/* ================= AKSESORIS: KACAMATA UV 3D ================= */}
        {aksesoris && (
          <group position={[0, 0.02, 0.195]}>
            <RoundedBox
              args={[0.14, 0.085, 0.025]}
              radius={0.018}
              smoothness={4}
              position={[-0.088, 0, 0]}
              castShadow
            >
              <meshStandardMaterial
                color={glassesHex}
                roughness={0.25}
                metalness={0.2}
              />
            </RoundedBox>
            <mesh position={[-0.088, 0, 0.014]}>
              <planeGeometry args={[0.11, 0.058]} />
              <meshStandardMaterial
                color="#0F172A"
                roughness={0.1}
                metalness={0.65}
              />
            </mesh>

            <RoundedBox
              args={[0.14, 0.085, 0.025]}
              radius={0.018}
              smoothness={4}
              position={[0.088, 0, 0]}
              castShadow
            >
              <meshStandardMaterial
                color={glassesHex}
                roughness={0.25}
                metalness={0.2}
              />
            </RoundedBox>
            <mesh position={[0.088, 0, 0.014]}>
              <planeGeometry args={[0.11, 0.058]} />
              <meshStandardMaterial
                color="#0F172A"
                roughness={0.1}
                metalness={0.65}
              />
            </mesh>

            <mesh position={[0, 0.018, 0]}>
              <boxGeometry args={[0.055, 0.018, 0.02]} />
              <meshStandardMaterial color={glassesHex} roughness={0.3} />
            </mesh>

            <mesh position={[-0.16, 0.01, -0.085]}>
              <boxGeometry args={[0.016, 0.016, 0.18]} />
              <meshStandardMaterial color={glassesHex} roughness={0.3} />
            </mesh>
            <mesh position={[0.16, 0.01, -0.085]}>
              <boxGeometry args={[0.016, 0.016, 0.18]} />
              <meshStandardMaterial color={glassesHex} roughness={0.3} />
            </mesh>
          </group>
        )}
      </group>

      {/* ================= ATASAN (2-TIER CONTOURED TORSO) ================= */}
      <group position={[0, 0.56, 0]}>
        {/* Upper Chest Block */}
        <RoundedBox
          args={[chestW, 0.4, torsoD]}
          radius={0.08}
          smoothness={4}
          position={[0, 0.14, 0]}
          castShadow
          receiveShadow
        >
          <meshStandardMaterial
            key={`top-u-${topMat.color}-${Boolean(topMat.map)}`}
            color={topMat.color}
            map={topMat.map}
            roughness={0.78}
          />
        </RoundedBox>

        {/* Lower Waist Tapered Block */}
        <RoundedBox
          args={[waistW, 0.36, torsoD * 0.94]}
          radius={0.075}
          smoothness={4}
          position={[0, -0.16, 0]}
          castShadow
          receiveShadow
        >
          <meshStandardMaterial
            key={`top-l-${topMat.color}-${Boolean(topMat.map)}`}
            color={topMat.color}
            map={topMat.map}
            roughness={0.78}
          />
        </RoundedBox>

        {/* Collar Detail */}
        <mesh position={[0, 0.35, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
          <torusGeometry args={[0.092 * headScale, 0.024, 16, 32]} />
          <meshStandardMaterial
            key={`collar-${topMat.color}-${Boolean(topMat.map)}`}
            color={topMat.color}
            map={topMat.map}
            roughness={0.75}
          />
        </mesh>

        {/* Shirt Placket Line */}
        {!isShortSleeveTop && (
          <mesh position={[0, 0.02, torsoD / 2 + 0.004]}>
            <boxGeometry args={[0.032, 0.62, 0.01]} />
            <meshStandardMaterial color="#CBD5E1" roughness={0.6} />
          </mesh>
        )}
      </group>

      {/* ================= OUTER LAYER (JACKET / BLAZER / HOODIE) ================= */}
      {outer && (
        <group position={[0, 0.56, 0]}>
          {/* Left Open Jacket Front Panel */}
          <RoundedBox
            args={[chestW * 0.41, 0.71, torsoD + 0.045]}
            radius={0.05}
            smoothness={4}
            position={[-chestW * 0.33, -0.01, 0.005]}
            castShadow
            receiveShadow
          >
            <meshStandardMaterial
              key={`outer-l-${outerMat.color}-${Boolean(outerMat.map)}`}
              color={outerMat.color}
              map={outerMat.map}
              roughness={0.72}
            />
          </RoundedBox>

          {/* Right Open Jacket Front Panel */}
          <RoundedBox
            args={[chestW * 0.41, 0.71, torsoD + 0.045]}
            radius={0.05}
            smoothness={4}
            position={[chestW * 0.33, -0.01, 0.005]}
            castShadow
            receiveShadow
          >
            <meshStandardMaterial
              key={`outer-r-${outerMat.color}-${Boolean(outerMat.map)}`}
              color={outerMat.color}
              map={outerMat.map}
              roughness={0.72}
            />
          </RoundedBox>

          {/* Back Panel Connecting Outer */}
          <RoundedBox
            args={[chestW + 0.03, 0.71, 0.12]}
            radius={0.05}
            smoothness={4}
            position={[0, -0.01, -(torsoD / 2 - 0.02)]}
            castShadow
          >
            <meshStandardMaterial
              key={`outer-b-${outerMat.color}-${Boolean(outerMat.map)}`}
              color={outerMat.color}
              map={outerMat.map}
              roughness={0.72}
            />
          </RoundedBox>

          {/* Blazer Lapels OR Hoodie Hood Collar */}
          {isBlazerOuter ? (
            <>
              <mesh
                position={[-0.09, 0.16, torsoD / 2 + 0.03]}
                rotation={[0, 0, -0.22]}
              >
                <boxGeometry args={[0.052, 0.34, 0.018]} />
                <meshStandardMaterial color={outer.warnaHex} roughness={0.65} />
              </mesh>
              <mesh
                position={[0.09, 0.16, torsoD / 2 + 0.03]}
                rotation={[0, 0, 0.22]}
              >
                <boxGeometry args={[0.052, 0.34, 0.018]} />
                <meshStandardMaterial color={outer.warnaHex} roughness={0.65} />
              </mesh>
            </>
          ) : isHoodieOuter ? (
            <mesh
              position={[0, 0.36, -0.06]}
              rotation={[0.45, 0, 0]}
              castShadow
            >
              <torusGeometry args={[0.135 * headScale, 0.052, 16, 32]} />
              <meshStandardMaterial color={outer.warnaHex} roughness={0.82} />
            </mesh>
          ) : (
            <mesh position={[0, 0.355, -0.01]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.11 * headScale, 0.028, 16, 32]} />
              <meshStandardMaterial color={outer.warnaHex} roughness={0.75} />
            </mesh>
          )}
        </group>
      )}

      {/* ================= ARMS & SLEEVES ================= */}
      {([-1, 1] as const).map((side) => {
        const sleeveMat = outer ? outerMat : topMat;
        const tilt = side * (isWanita ? -0.08 : -0.1);

        return (
          <group
            key={`arm-${side}`}
            position={[side * armOffsetX, 0.84, 0]}
            rotation={[0, 0, tilt]}
          >
            {/* Upper Sleeve */}
            <mesh position={[0, -0.17, 0]} castShadow>
              <cylinderGeometry
                args={[
                  (outer ? 0.09 : 0.08) * limbScale,
                  (outer ? 0.08 : 0.072) * limbScale,
                  0.34,
                  24,
                ]}
              />
              <meshStandardMaterial
                key={`u-sleeve-${side}-${sleeveMat.color}-${Boolean(
                  sleeveMat.map
                )}`}
                color={sleeveMat.color}
                map={sleeveMat.map}
                roughness={0.76}
              />
            </mesh>

            {/* Forearm */}
            <mesh position={[0, -0.47, 0.01]} castShadow>
              <cylinderGeometry
                args={[
                  (isShortSleeveTop ? 0.056 : outer ? 0.076 : 0.066) *
                    limbScale,
                  (isShortSleeveTop ? 0.046 : 0.056) * limbScale,
                  0.32,
                  24,
                ]}
              />
              {isShortSleeveTop ? (
                <meshStandardMaterial color={mannequinSkin} roughness={0.55} />
              ) : (
                <meshStandardMaterial
                  key={`l-sleeve-${side}-${sleeveMat.color}-${Boolean(
                    sleeveMat.map
                  )}`}
                  color={sleeveMat.color}
                  map={sleeveMat.map}
                  roughness={0.76}
                />
              )}
            </mesh>

            {/* Mannequin Hand */}
            <mesh
              position={[0, -0.67, 0.02]}
              scale={[0.85 * limbScale, 1.12, 0.7 * limbScale]}
              castShadow
            >
              <sphereGeometry args={[0.05, 20, 20]} />
              <meshStandardMaterial color={mannequinSkin} roughness={0.55} />
            </mesh>
          </group>
        );
      })}

      {/* ================= BAWAHAN (HIP & TROUSER LEGS) ================= */}
      <group position={[0, 0.14, 0]}>
        <RoundedBox
          args={[hipW, 0.21, hipD]}
          radius={0.055}
          smoothness={4}
          castShadow
          receiveShadow
        >
          <meshStandardMaterial
            key={`hip-${bottomMat.color}-${Boolean(bottomMat.map)}`}
            color={bottomMat.color}
            map={bottomMat.map}
            roughness={0.8}
          />
        </RoundedBox>

        {/* Belt Line */}
        <mesh position={[0, 0.09, 0]}>
          <boxGeometry args={[hipW + 0.01, 0.032, hipD + 0.01]} />
          <meshStandardMaterial color="#1E293B" roughness={0.45} />
        </mesh>

        {/* Left & Right Trouser Legs */}
        {([-1, 1] as const).map((side) => (
          <group key={`leg-${side}`} position={[side * legOffsetX, -0.62, 0]}>
            <mesh castShadow receiveShadow>
              <cylinderGeometry
                args={[
                  (isWanita ? 0.104 : 0.108) * limbScale,
                  (isWanita ? 0.076 : 0.082) * limbScale,
                  1.08,
                  28,
                ]}
              />
              <meshStandardMaterial
                key={`leg-mesh-${side}-${bottomMat.color}-${Boolean(
                  bottomMat.map
                )}`}
                color={bottomMat.color}
                map={bottomMat.map}
                roughness={0.8}
              />
            </mesh>
            <mesh position={[0, -0.53, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry
                args={[
                  (isWanita ? 0.076 : 0.082) * limbScale,
                  0.012,
                  12,
                  28,
                ]}
              />
              <meshStandardMaterial
                color={bawahan?.warnaHex || "#1E293B"}
                roughness={0.8}
              />
            </mesh>
          </group>
        ))}
      </group>

      {/* ================= ALAS KAKI (SNEAKERS / FORMAL SHOES) ================= */}
      {([-1, 1] as const).map((side) => (
        <group
          key={`shoe-${side}`}
          position={[side * legOffsetX, -1.14, 0.055]}
        >
          <RoundedBox
            args={[0.152 * limbScale, 0.1, isWanita ? 0.285 : 0.305]}
            radius={0.042}
            smoothness={4}
            position={[0, 0.02, 0]}
            castShadow
            receiveShadow
          >
            <meshStandardMaterial
              key={`shoe-up-${side}-${shoeMat.color}-${Boolean(shoeMat.map)}`}
              color={shoeMat.color}
              map={shoeMat.map}
              roughness={isFormalShoe ? 0.28 : 0.65}
              metalness={isFormalShoe ? 0.18 : 0.02}
            />
          </RoundedBox>

          <RoundedBox
            args={[0.162 * limbScale, 0.036, isWanita ? 0.3 : 0.32]}
            radius={0.014}
            smoothness={4}
            position={[0, -0.045, 0]}
            castShadow
          >
            <meshStandardMaterial
              color={isFormalShoe ? "#1E293B" : "#FFFFFF"}
              roughness={0.5}
            />
          </RoundedBox>
        </group>
      ))}
    </group>
  );
}

export default function Avatar3DScene(props: AvatarOutfitProps) {
  const isWarm = props.lightingMode === "hangat";
  const studioBg = isWarm ? "#E5E0D6" : "#E5E7EB";

  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{ position: [0, 0.3, 3.95], fov: 38 }}
      gl={{ antialias: true, preserveDrawingBuffer: false }}
    >
      <color attach="background" args={[studioBg]} />
      <fog attach="fog" args={[studioBg, 5.5, 11.5]} />

      {/* Fitting Studio Balanced Contrast Lighting */}
      <ambientLight
        intensity={isWarm ? 0.68 : 0.78}
        color={isWarm ? "#FFFBEB" : "#FFFFFF"}
      />
      <directionalLight
        castShadow
        position={[2.8, 4.4, 3.6]}
        intensity={isWarm ? 1.38 : 1.3}
        color={isWarm ? "#FDE68A" : "#FFFFFF"}
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
      />
      <directionalLight
        position={[-2.6, 2.4, 1.8]}
        intensity={0.48}
        color={isWarm ? "#FED7AA" : "#F1F5F9"}
      />
      <hemisphereLight
        args={[isWarm ? "#FEF3C7" : "#FFFFFF", "#94A3B8", 0.38]}
      />

      <FittingStudioEnvironment isWarm={isWarm} />

      <ProceduralMannequin
        atasan={props.atasan}
        bawahan={props.bawahan}
        outer={props.outer}
        alasKaki={props.alasKaki}
        aksesoris={props.aksesoris}
        siluet={props.siluet}
        postur={props.postur}
      />

      {/* Soft Contact Shadows directly beneath shoes on podium */}
      <ContactShadows
        position={[0, -1.205, 0]}
        opacity={0.38}
        scale={2.8}
        blur={2.2}
        far={2.2}
      />

      <CameraController
        resetTrigger={props.resetTrigger}
        autoRotate={props.autoRotate}
      />
    </Canvas>
  );
}
