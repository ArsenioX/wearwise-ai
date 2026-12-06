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
  customWidthScale?: number;
  customLengthScale?: number;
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
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = hex || "#CBD5E1";
  ctx.fillRect(0, 0, 256, 256);

  const clean = (hex || "#CBD5E1").replace("#", "");
  const r = parseInt(clean.slice(0, 2) || "cb", 16);
  const g = parseInt(clean.slice(2, 4) || "d5", 16);
  const b = parseInt(clean.slice(4, 6) || "e1", 16);
  const isLight = 0.2126 * r + 0.7152 * g + 0.0722 * b > 155;

  const linePrimary = isLight
    ? "rgba(15, 23, 42, 0.25)"
    : "rgba(248, 250, 252, 0.28)";
  const lineSecondary = isLight
    ? "rgba(15, 81, 50, 0.18)"
    : "rgba(245, 158, 11, 0.24)";

  if (motif === "Garis") {
    ctx.fillStyle = linePrimary;
    for (let x = 0; x < 256; x += 32) {
      ctx.fillRect(x, 0, 7, 256);
    }
    ctx.fillStyle = lineSecondary;
    for (let x = 16; x < 256; x += 32) {
      ctx.fillRect(x, 0, 3, 256);
    }
  } else if (motif === "Kotak-kotak") {
    ctx.fillStyle = isLight
      ? "rgba(15, 23, 42, 0.05)"
      : "rgba(255, 255, 255, 0.05)";
    for (let y = 0; y < 256; y += 64) {
      for (let x = 0; x < 256; x += 64) {
        ctx.fillRect(x, y, 32, 32);
      }
    }
    ctx.fillStyle = linePrimary;
    for (let i = 0; i < 256; i += 48) {
      ctx.fillRect(i, 0, 7, 256);
      ctx.fillRect(0, i, 256, 7);
    }
    ctx.fillStyle = lineSecondary;
    for (let i = 24; i < 256; i += 48) {
      ctx.fillRect(i, 0, 3, 256);
      ctx.fillRect(0, i, 256, 3);
    }
  } else {
    ctx.fillStyle = isLight
      ? "rgba(15, 23, 42, 0.03)"
      : "rgba(255, 255, 255, 0.03)";
    for (let y = 0; y < 256; y += 12) {
      ctx.fillRect(0, y, 256, 2);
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

        <mesh position={[0, 0, 0.016]}>
          <planeGeometry args={[1.24, 2.64]} />
          <meshStandardMaterial color="#CBD5E1" roughness={0.5} />
        </mesh>

        <mesh position={[0, 0, 0.022]} receiveShadow>
          <planeGeometry args={[1.19, 2.59]} />
          <meshStandardMaterial
            color={isWarm ? "#F4F1EA" : "#EEF2F6"}
            roughness={0.14}
            metalness={0.34}
          />
        </mesh>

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
  customWidthScale,
  customLengthScale,
}: Omit<AvatarOutfitProps, "lightingMode" | "autoRotate" | "resetTrigger">) {
  const mannequinSkin = "#DFD5CA";
  const mannequinJoint = "#CFC2B4";

  const topMat = useGarmentMaterialProps(atasan, "#FFFFFF");
  const bottomMat = useGarmentMaterialProps(bawahan, "#1E293B");
  const outerMat = useGarmentMaterialProps(outer, "#1E3A8A");
  const shoeMat = useGarmentMaterialProps(alasKaki, "#F8FAFC");

  const isWanita = siluet === "Wanita";
  const baseW =
    postur === "Ramping" ? 0.88 : postur === "Berisi" ? 1.15 : 1.0;
  const baseD =
    postur === "Ramping" ? 0.88 : postur === "Berisi" ? 1.16 : 1.0;

  // Blend posture preset with TB/BB fine-tuning if provided
  const wScale = customWidthScale ? (baseW + customWidthScale) / 2 : baseW;
  const dScale = customWidthScale ? (baseD + customWidthScale) / 2 : baseD;
  const limbScale =
    postur === "Ramping" ? 0.9 : postur === "Berisi" ? 1.1 : 1.0;

  const shoulderMul = isWanita ? 0.88 : 1.04;
  const waistMul = isWanita ? 0.78 : 0.95;
  const hipMul = isWanita ? 1.05 : 0.98;
  const headScale = isWanita ? 0.95 : 1.0;
  const heightScale =
    (isWanita ? 0.97 : 1.01) * (customLengthScale ? customLengthScale : 1.0);

  const chestW = 0.56 * shoulderMul * wScale;
  const waistW = 0.52 * waistMul * wScale;
  const torsoD = 0.28 * dScale;
  const hipW = 0.5 * hipMul * wScale;
  const hipD = 0.265 * dScale;

  const armOffsetX = chestW / 2 + 0.072 * limbScale;
  const legOffsetX = Math.max(0.115, hipW * 0.265);

  const topName = (atasan?.nama || "").toLowerCase();
  const isCrewneckTop =
    topName.includes("kaos") ||
    topName.includes("t-shirt") ||
    topName.includes("tee") ||
    topName.includes("oversized");
  const showBareForearms = isCrewneckTop && !outer;

  const outerName = (outer?.nama || "").toLowerCase();
  const isBlazerOuter =
    outerName.includes("blazer") || outerName.includes("jas");
  const isHoodieOuter =
    outerName.includes("hoodie") || outerName.includes("fleece");

  const shoeName = (alasKaki?.nama || "").toLowerCase();
  const isSlideSandal =
    shoeName.includes("sandal") || shoeName.includes("slide");
  const isCrocsShoe = shoeName.includes("crocs") || shoeName.includes("clog");
  const isFormalShoe =
    (alasKaki?.formalitas ?? 2) >= 4 ||
    shoeName.includes("pantofel") ||
    shoeName.includes("loafer") ||
    shoeName.includes("derby");

  const accName = (aksesoris?.nama || "").toLowerCase();
  const isCapAcc =
    accName.includes("topi") ||
    accName.includes("baseball") ||
    accName.includes("cap");
  const isWatchAcc = accName.includes("jam") || accName.includes("watch");
  const isHeadsetAcc =
    accName.includes("headset") || accName.includes("headphone");
  const isMaskAcc = accName.includes("masker") || accName.includes("mask");
  const isGlassesAcc =
    Boolean(aksesoris) &&
    !isCapAcc &&
    !isWatchAcc &&
    !isHeadsetAcc &&
    !isMaskAcc;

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

        {/* ================= AKSESORIS KEPALA & WAJAH ================= */}
        {/* 1. Kacamata UV Semi-Transparan */}
        {aksesoris && isGlassesAcc && (
          <group position={[0, 0.025, 0.192]}>
            {([-1, 1] as const).map((side) => (
              <group
                key={`lens-${side}`}
                position={[side * 0.082, 0, 0]}
                rotation={[0, side * -0.12, 0]}
              >
                {/* Thin Curved Outer Rim (Not a Solid Block) */}
                <mesh scale={[1.18, 0.86, 0.9]} castShadow>
                  <torusGeometry args={[0.054, 0.0075, 16, 36]} />
                  <meshStandardMaterial
                    color={glassesHex}
                    roughness={0.28}
                    metalness={0.25}
                  />
                </mesh>

                {/* Curved Semi-Transparent Tinted Lens (~0.72 opacity) */}
                <mesh position={[0, 0, 0.002]} scale={[1.15, 0.84, 0.25]}>
                  <sphereGeometry
                    args={[0.052, 24, 24, 0, Math.PI * 2, 0, Math.PI * 0.5]}
                  />
                  <meshStandardMaterial
                    color="#0F172A"
                    transparent
                    opacity={0.72}
                    roughness={0.12}
                    metalness={0.35}
                    depthWrite={false}
                  />
                </mesh>

                {/* Subtle Diagonal White Sheen Lines on Lens */}
                <mesh
                  position={[-0.012, 0.005, 0.016]}
                  rotation={[0, 0, -0.52]}
                >
                  <planeGeometry args={[0.011, 0.062]} />
                  <meshBasicMaterial
                    color="#FFFFFF"
                    transparent
                    opacity={0.48}
                  />
                </mesh>
                <mesh
                  position={[0.008, 0.002, 0.016]}
                  rotation={[0, 0, -0.52]}
                >
                  <planeGeometry args={[0.005, 0.048]} />
                  <meshBasicMaterial
                    color="#FFFFFF"
                    transparent
                    opacity={0.32}
                  />
                </mesh>
              </group>
            ))}

            {/* Slim Curved Nose Bridge */}
            <mesh position={[0, 0.014, 0.006]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.0055, 0.0055, 0.042, 12]} />
              <meshStandardMaterial
                color={glassesHex}
                roughness={0.3}
                metalness={0.25}
              />
            </mesh>

            {/* Thin Temple Arms Extending Toward Ears */}
            <mesh position={[-0.148, 0.01, -0.082]} rotation={[0, 0.08, 0]}>
              <boxGeometry args={[0.01, 0.012, 0.175]} />
              <meshStandardMaterial color={glassesHex} roughness={0.3} />
            </mesh>
            <mesh position={[0.148, 0.01, -0.082]} rotation={[0, -0.08, 0]}>
              <boxGeometry args={[0.01, 0.012, 0.175]} />
              <meshStandardMaterial color={glassesHex} roughness={0.3} />
            </mesh>
          </group>
        )}

        {/* 2. Topi Baseball */}
        {aksesoris && isCapAcc && (
          <group position={[0, 0.09, 0]}>
            {/* Structured Cap Crown Dome */}
            <mesh scale={[0.96, 0.85, 1.02]} castShadow>
              <sphereGeometry
                args={[0.205, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.52]}
              />
              <meshStandardMaterial color={glassesHex} roughness={0.72} />
            </mesh>
            {/* Top Crown Button */}
            <mesh position={[0, 0.175, 0]}>
              <sphereGeometry args={[0.018, 12, 12]} />
              <meshStandardMaterial color={glassesHex} roughness={0.6} />
            </mesh>
            {/* Curved Forward Visor Bill */}
            <RoundedBox
              args={[0.25, 0.018, 0.19]}
              radius={0.008}
              smoothness={4}
              position={[0, 0.005, 0.21]}
              rotation={[0.18, 0, 0]}
              castShadow
            >
              <meshStandardMaterial color={glassesHex} roughness={0.68} />
            </RoundedBox>
          </group>
        )}

        {/* 3. Headset Wireless */}
        {aksesoris && isHeadsetAcc && (
          <group position={[0, 0.02, 0]}>
            {/* Over-Head Padded Band */}
            <mesh position={[0, 0.02, 0]}>
              <torusGeometry args={[0.215, 0.018, 16, 36, Math.PI]} />
              <meshStandardMaterial
                color={glassesHex}
                roughness={0.4}
                metalness={0.2}
              />
            </mesh>
            {/* Left & Right Earcups */}
            {([-1, 1] as const).map((side) => (
              <group key={`earcup-${side}`} position={[side * 0.205, -0.01, 0]}>
                <RoundedBox
                  args={[0.055, 0.12, 0.095]}
                  radius={0.024}
                  smoothness={4}
                  castShadow
                >
                  <meshStandardMaterial
                    color={glassesHex}
                    roughness={0.35}
                    metalness={0.25}
                  />
                </RoundedBox>
                <mesh position={[-side * 0.022, 0, 0]}>
                  <boxGeometry args={[0.02, 0.095, 0.075]} />
                  <meshStandardMaterial color="#334155" roughness={0.75} />
                </mesh>
              </group>
            ))}
          </group>
        )}

        {/* 4. Masker Kain */}
        {aksesoris && isMaskAcc && (
          <group position={[0, -0.065, 0.135]}>
            <mesh scale={[0.92, 0.78, 0.58]} castShadow>
              <sphereGeometry
                args={[0.145, 24, 20, 0, Math.PI * 2, 0, Math.PI * 0.55]}
              />
              <meshStandardMaterial
                color={glassesHex}
                roughness={0.82}
              />
            </mesh>
            {/* Thin Elastic Ear Loops */}
            <mesh position={[-0.13, 0.02, -0.06]} rotation={[0, 0.5, 0]}>
              <boxGeometry args={[0.008, 0.008, 0.12]} />
              <meshStandardMaterial color="#475569" roughness={0.7} />
            </mesh>
            <mesh position={[0.13, 0.02, -0.06]} rotation={[0, -0.5, 0]}>
              <boxGeometry args={[0.008, 0.008, 0.12]} />
              <meshStandardMaterial color="#475569" roughness={0.7} />
            </mesh>
          </group>
        )}
      </group>

      {/* ================= ATASAN (SYNCHRONIZED COLLAR, BUTTONS & MOTIF) ================= */}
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

        {isCrewneckTop ? (
          /* KAOS: Circular Ribbed Crew-Neck Collar */
          <mesh
            position={[0, 0.345, 0.008]}
            rotation={[Math.PI / 2 + 0.08, 0, 0]}
            castShadow
          >
            <torusGeometry args={[0.094 * headScale, 0.02, 16, 36]} />
            <meshStandardMaterial
              color={atasan?.warnaHex || "#1E293B"}
              roughness={0.82}
            />
          </mesh>
        ) : (
          /* KEMEJA: Folded Pointed Collar Wings + Vertical Button Placket & Buttons */
          <group>
            {/* Neck Stand */}
            <mesh
              position={[0, 0.35, -0.005]}
              rotation={[Math.PI / 2, 0, 0]}
              castShadow
            >
              <torusGeometry args={[0.088 * headScale, 0.018, 14, 32]} />
              <meshStandardMaterial
                key={`stand-${topMat.color}-${Boolean(topMat.map)}`}
                color={topMat.color}
                map={topMat.map}
                roughness={0.7}
              />
            </mesh>

            {/* Left & Right Folded Pointed Shirt Collar Flaps */}
            <mesh
              position={[-0.052, 0.315, torsoD / 2 - 0.01]}
              rotation={[0.28, 0.22, -0.45]}
              castShadow
            >
              <boxGeometry args={[0.085, 0.052, 0.014]} />
              <meshStandardMaterial
                color={atasan?.warnaHex || "#FFFFFF"}
                roughness={0.65}
              />
            </mesh>
            <mesh
              position={[0.052, 0.315, torsoD / 2 - 0.01]}
              rotation={[0.28, -0.22, 0.45]}
              castShadow
            >
              <boxGeometry args={[0.085, 0.052, 0.014]} />
              <meshStandardMaterial
                color={atasan?.warnaHex || "#FFFFFF"}
                roughness={0.65}
              />
            </mesh>

            {/* Vertical Button Placket Strip */}
            <mesh position={[0, 0.0, torsoD / 2 + 0.004]}>
              <boxGeometry args={[0.034, 0.64, 0.01]} />
              <meshStandardMaterial color="#E2E8F0" roughness={0.55} />
            </mesh>

            {/* 5 Distinct Shirt Buttons */}
            {[0.22, 0.11, 0.0, -0.11, -0.22].map((by, idx) => (
              <mesh
                key={`btn-${idx}`}
                position={[0, by, torsoD / 2 + 0.011]}
                rotation={[Math.PI / 2, 0, 0]}
              >
                <cylinderGeometry args={[0.009, 0.009, 0.006, 14]} />
                <meshStandardMaterial color="#94A3B8" roughness={0.4} />
              </mesh>
            ))}
          </group>
        )}
      </group>

      {/* ================= OUTER LAYER (OPEN FRONT REVEALING ATASAN + LAPELS) ================= */}
      {outer && (
        <group position={[0, 0.56, 0]}>
          {/* Left Open Jacket Front Panel (Leaves Center Open to Show Atasan) */}
          <RoundedBox
            args={[chestW * 0.36, 0.71, torsoD + 0.048]}
            radius={0.048}
            smoothness={4}
            position={[-chestW * 0.35, -0.01, 0.006]}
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
            args={[chestW * 0.36, 0.71, torsoD + 0.048]}
            radius={0.048}
            smoothness={4}
            position={[chestW * 0.35, -0.01, 0.006]}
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

          {/* Open Lapels / Collar Details Synchronized to Outer Type */}
          {isBlazerOuter ? (
            <>
              {/* Tailored Notched Blazer Lapels */}
              <mesh
                position={[-chestW * 0.17, 0.15, torsoD / 2 + 0.032]}
                rotation={[0, 0.12, -0.24]}
                castShadow
              >
                <boxGeometry args={[0.068, 0.38, 0.018]} />
                <meshStandardMaterial color={outer.warnaHex} roughness={0.6} />
              </mesh>
              <mesh
                position={[chestW * 0.17, 0.15, torsoD / 2 + 0.032]}
                rotation={[0, -0.12, 0.24]}
                castShadow
              >
                <boxGeometry args={[0.068, 0.38, 0.018]} />
                <meshStandardMaterial color={outer.warnaHex} roughness={0.6} />
              </mesh>
            </>
          ) : isHoodieOuter ? (
            <>
              <mesh
                position={[0, 0.36, -0.06]}
                rotation={[0.45, 0, 0]}
                castShadow
              >
                <torusGeometry args={[0.135 * headScale, 0.052, 16, 32]} />
                <meshStandardMaterial color={outer.warnaHex} roughness={0.82} />
              </mesh>
              {/* Hoodie Drawstrings */}
              <mesh position={[-0.055, 0.2, torsoD / 2 + 0.028]}>
                <cylinderGeometry args={[0.005, 0.005, 0.22, 8]} />
                <meshStandardMaterial color="#E2E8F0" roughness={0.5} />
              </mesh>
              <mesh position={[0.055, 0.21, torsoD / 2 + 0.028]}>
                <cylinderGeometry args={[0.005, 0.005, 0.2, 8]} />
                <meshStandardMaterial color="#E2E8F0" roughness={0.5} />
              </mesh>
            </>
          ) : (
            <>
              {/* Bomber / Jacket Open Collar & Metallic Zipper Trim */}
              <mesh position={[0, 0.355, -0.015]} rotation={[Math.PI / 2, 0, 0]}>
                <torusGeometry
                  args={[0.108 * headScale, 0.026, 16, Math.PI * 1.4]}
                />
                <meshStandardMaterial color={outer.warnaHex} roughness={0.75} />
              </mesh>
              <mesh position={[-chestW * 0.168, -0.01, torsoD / 2 + 0.03]}>
                <boxGeometry args={[0.012, 0.66, 0.012]} />
                <meshStandardMaterial
                  color="#CBD5E1"
                  metalness={0.55}
                  roughness={0.3}
                />
              </mesh>
              <mesh position={[chestW * 0.168, -0.01, torsoD / 2 + 0.03]}>
                <boxGeometry args={[0.012, 0.66, 0.012]} />
                <meshStandardMaterial
                  color="#CBD5E1"
                  metalness={0.55}
                  roughness={0.3}
                />
              </mesh>
            </>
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

            <mesh position={[0, -0.47, 0.01]} castShadow>
              <cylinderGeometry
                args={[
                  (showBareForearms ? 0.056 : outer ? 0.076 : 0.066) *
                    limbScale,
                  (showBareForearms ? 0.046 : 0.056) * limbScale,
                  0.32,
                  24,
                ]}
              />
              {showBareForearms ? (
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

            {/* 5. Jam Tangan Kulit on Left Wrist */}
            {aksesoris && isWatchAcc && side === -1 && (
              <group position={[0, -0.6, 0.012]}>
                <mesh rotation={[Math.PI / 2, 0, 0]}>
                  <torusGeometry
                    args={[0.056 * limbScale, 0.014, 14, 28]}
                  />
                  <meshStandardMaterial color={glassesHex} roughness={0.6} />
                </mesh>
                <mesh
                  position={[-0.048 * limbScale, 0, 0.02]}
                  rotation={[0, -0.4, Math.PI / 2]}
                >
                  <cylinderGeometry args={[0.028, 0.028, 0.014, 20]} />
                  <meshStandardMaterial
                    color="#E2E8F0"
                    metalness={0.6}
                    roughness={0.25}
                  />
                </mesh>
                <mesh
                  position={[-0.052 * limbScale, 0, 0.024]}
                  rotation={[0, -0.4, Math.PI / 2]}
                >
                  <cylinderGeometry args={[0.022, 0.022, 0.016, 20]} />
                  <meshStandardMaterial color="#F8FAFC" roughness={0.3} />
                </mesh>
              </group>
            )}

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

        <mesh position={[0, 0.09, 0]}>
          <boxGeometry args={[hipW + 0.01, 0.032, hipD + 0.01]} />
          <meshStandardMaterial color="#1E293B" roughness={0.45} />
        </mesh>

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

      {/* ================= ALAS KAKI (SNEAKERS / PANTOFEL / SANDAL / CROCS) ================= */}
      {([-1, 1] as const).map((side) => (
        <group
          key={`shoe-${side}`}
          position={[side * legOffsetX, -1.14, 0.055]}
        >
          {isSlideSandal ? (
            /* Sandal Slide: Open-Toe Footbed + Mannequin Foot + Wide Midfoot Strap */
            <>
              <RoundedBox
                args={[0.135 * limbScale, 0.068, isWanita ? 0.26 : 0.28]}
                radius={0.03}
                smoothness={4}
                position={[0, 0.005, 0]}
                castShadow
              >
                <meshStandardMaterial color={mannequinSkin} roughness={0.55} />
              </RoundedBox>
              {/* Wide Slide Strap */}
              <RoundedBox
                args={[0.158 * limbScale, 0.078, 0.12]}
                radius={0.025}
                smoothness={4}
                position={[0, 0.018, 0.015]}
                castShadow
              >
                <meshStandardMaterial
                  key={`slide-st-${side}-${shoeMat.color}`}
                  color={shoeMat.color}
                  map={shoeMat.map}
                  roughness={0.6}
                />
              </RoundedBox>
              {/* Slide Sole */}
              <RoundedBox
                args={[0.162 * limbScale, 0.032, isWanita ? 0.295 : 0.315]}
                radius={0.014}
                smoothness={4}
                position={[0, -0.045, 0]}
                castShadow
              >
                <meshStandardMaterial
                  color={alasKaki?.warnaHex || "#1E293B"}
                  roughness={0.65}
                />
              </RoundedBox>
            </>
          ) : isCrocsShoe ? (
            /* Crocs Klasik: Chunky Rounded Clog + Ventilation Dots + Heel Strap */
            <>
              <RoundedBox
                args={[0.165 * limbScale, 0.105, isWanita ? 0.29 : 0.31]}
                radius={0.048}
                smoothness={4}
                position={[0, 0.02, 0.005]}
                castShadow
                receiveShadow
              >
                <meshStandardMaterial
                  key={`croc-up-${side}-${shoeMat.color}`}
                  color={shoeMat.color}
                  map={shoeMat.map}
                  roughness={0.55}
                />
              </RoundedBox>
              {/* Ventilation Port Accents */}
              {[-0.03, 0, 0.03].map((vx, vIdx) => (
                <mesh
                  key={`vent-${vIdx}`}
                  position={[vx, 0.074, 0.075]}
                  rotation={[-0.2, 0, 0]}
                >
                  <cylinderGeometry args={[0.009, 0.009, 0.006, 10]} />
                  <meshStandardMaterial color="#64748B" roughness={0.8} />
                </mesh>
              ))}
              <RoundedBox
                args={[0.172 * limbScale, 0.038, isWanita ? 0.305 : 0.325]}
                radius={0.016}
                smoothness={4}
                position={[0, -0.044, 0.005]}
                castShadow
              >
                <meshStandardMaterial
                  color={alasKaki?.warnaHex || "#F8FAFC"}
                  roughness={0.6}
                />
              </RoundedBox>
            </>
          ) : (
            /* Default Sneakers / Formal Shoes */
            <>
              <RoundedBox
                args={[0.152 * limbScale, 0.1, isWanita ? 0.285 : 0.305]}
                radius={0.042}
                smoothness={4}
                position={[0, 0.02, 0]}
                castShadow
                receiveShadow
              >
                <meshStandardMaterial
                  key={`shoe-up-${side}-${shoeMat.color}-${Boolean(
                    shoeMat.map
                  )}`}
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
            </>
          )}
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
        customWidthScale={props.customWidthScale}
        customLengthScale={props.customLengthScale}
      />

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
