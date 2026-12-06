"use client";

import React, { useState, useRef, useMemo, useEffect } from "react";
import {
  ImageUp,
  Sparkles,
  Award,
  Download,
  Eye,
  CheckCircle2,
  RefreshCw,
  Loader2,
  AlertTriangle,
  Sun,
  Clock,
  Maximize2,
  X,
  Columns2,
  SlidersHorizontal,
} from "lucide-react";
import GarmentIllustration from "@/components/GarmentIllustration";
import {
  type GarmentCategory,
  type GarmentItem,
  type WeatherCondition,
} from "@/context/WardrobeContext";
import { type GarmentSizeLabel } from "@/lib/bodyProfile";
import { parseStylistPrompt, solveOutfits } from "@/lib/stylistEngine";
import { isLightHex, type Point2D } from "@/lib/poseOutfitOverlay";
import {
  buildTryOnCacheKey,
  preprocessImageForTryOn,
  validatePoseLandmarks,
  type PoseValidationResult,
  type PreprocessedTryOnImage,
} from "@/utils/imagePreprocess";

export { buildTryOnCacheKey };

export interface RawPoseLandmark {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
}

export interface CuratedLookVariation {
  id: string;
  peringkat: number;
  judul: string;
  skor: number;
  atasan: GarmentItem | null;
  bawahan: GarmentItem | null;
  outer: GarmentItem | null;
  alasKaki: GarmentItem | null;
  aksesoris: GarmentItem | null;
}

export interface FullBodyPhotoSession {
  preprocessed: PreprocessedTryOnImage;
  rawPoseLandmarks: RawPoseLandmark[] | null;
  overlayLandmarks: RawPoseLandmark[];
  poseValidation: PoseValidationResult;
  poseNote: string;
  isDemoSilhouette: boolean;
}

export type TryOnCompareViewMode = "ai" | "2d" | "original";

export type TryOnImageSource =
  | "cat-vton"
  | "kolors-vton"
  | "idm-vton"
  | "oot-diffusion";

export interface GeminiTryOnAuditResult {
  /** Final head-to-toe photorealistic try-on image (VTON + perspective-aligned Shoes & Eyewear). */
  compositeImageUrl: string;
  /** Raw VTON image returned by Hugging Face Full-Body VTON Space. */
  generatedImageUrl: string;
  tryOnSource: TryOnImageSource;
  tryOnStatusNote: string;
  /** Always false/undefined: a missing VTON photo is surfaced as an error card, never a vector fallback. */
  isFallback?: boolean;
  fitScore: number;
  lightingFilter: string;
  fabricDrapeNote: string;
  stylingVerdict: string;
}

export interface BatchRenderProgress {
  isRunning: boolean;
  completed: number;
  total: number;
}

export interface FullBodyPhotoStageProps {
  items: GarmentItem[];
  cuacaAktif: WeatherCondition;
  curatedLooks?: CuratedLookVariation[];
  outfitCollagePreviews?: Record<string, string>;
  tbCm: number;
  bbKg: number;
  recommendedSize: GarmentSizeLabel;
  onUpdateBodyProfile?: (nextTb: number, nextBb: number) => void;
  onApplyLook: (slots: Partial<Record<GarmentCategory, string | null>>) => void;
  photoSession: FullBodyPhotoSession | null;
  onPhotoSessionChange: (session: FullBodyPhotoSession) => void;
  geminiTryOnCache: Record<string, GeminiTryOnAuditResult>;
  cardCompareModes: Record<string, TryOnCompareViewMode>;
  onChangeCardCompareMode: (
    cacheKey: string,
    mode: TryOnCompareViewMode
  ) => void;
  loadingTryOnMap: Record<string, boolean>;
  queuedTryOnMap?: Record<string, number>;
  tryOnErrorMap: Record<string, string>;
  onRenderGeminiLook: (
    look: CuratedLookVariation,
    options?: { forceRetry?: boolean }
  ) => void;
  batchProgress?: BatchRenderProgress;
  onGenerateAllLooks?: () => void;
  autoRenderOnUpload?: boolean;
  onAutoRenderOnUploadChange?: (checked: boolean) => void;
  onOpenLightbox?: (look: CuratedLookVariation, cacheKey: string) => void;
}

const WASM_CDN_PRIMARY =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm";
const WASM_CDN_FALLBACK =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm";
const POSE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

function clampByte(v: number): number {
  return Math.min(255, Math.max(0, Math.round(v)));
}

function parseHexToRgb(
  hex: string | undefined,
  fallback = "#1E293B"
): { r: number; g: number; b: number } {
  const clean = (hex || fallback).replace("#", "").trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return { r, g, b };
    }
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return { r, g, b };
    }
  }
  return { r: 30, g: 41, b: 59 };
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Gagal memuat gambar VTON"));
    img.src = src;
  });
}

function buildFallbackProportionalLandmarks(): RawPoseLandmark[] {
  const pts: RawPoseLandmark[] = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    visibility: 0.9,
  }));
  // Head & Face
  pts[0] = { x: 0.5, y: 0.145, visibility: 0.95 }; // Nose
  pts[2] = { x: 0.472, y: 0.132, visibility: 0.95 }; // Left eye
  pts[5] = { x: 0.528, y: 0.132, visibility: 0.95 }; // Right eye
  pts[7] = { x: 0.448, y: 0.14, visibility: 0.9 }; // Left ear
  pts[8] = { x: 0.552, y: 0.14, visibility: 0.9 }; // Right ear
  // Shoulders, Elbows, Wrists
  pts[11] = { x: 0.39, y: 0.245, visibility: 0.98 };
  pts[12] = { x: 0.61, y: 0.245, visibility: 0.98 };
  pts[13] = { x: 0.345, y: 0.39, visibility: 0.95 };
  pts[14] = { x: 0.655, y: 0.39, visibility: 0.95 };
  pts[15] = { x: 0.33, y: 0.52, visibility: 0.92 };
  pts[16] = { x: 0.67, y: 0.52, visibility: 0.92 };
  // Hips, Knees, Ankles, Heels, Feet
  pts[23] = { x: 0.43, y: 0.51, visibility: 0.98 };
  pts[24] = { x: 0.57, y: 0.51, visibility: 0.98 };
  pts[25] = { x: 0.425, y: 0.71, visibility: 0.96 };
  pts[26] = { x: 0.575, y: 0.71, visibility: 0.96 };
  pts[27] = { x: 0.425, y: 0.89, visibility: 0.95 };
  pts[28] = { x: 0.575, y: 0.89, visibility: 0.95 };
  pts[29] = { x: 0.432, y: 0.91, visibility: 0.9 };
  pts[30] = { x: 0.568, y: 0.91, visibility: 0.9 };
  pts[31] = { x: 0.405, y: 0.94, visibility: 0.9 };
  pts[32] = { x: 0.595, y: 0.94, visibility: 0.9 };
  return pts;
}

/**
 * Renders ONLY clean MediaPipe pose landmarks over the user's photo for inspection.
 */
function renderPoseSkeletonOnlyCanvas(
  img: HTMLImageElement,
  landmarks: RawPoseLandmark[]
): string {
  const maxH = 680;
  const scale = Math.min(
    1,
    maxH / Math.max(1, img.naturalHeight || img.height)
  );
  const cw = Math.max(280, Math.round((img.naturalWidth || img.width) * scale));
  const ch = Math.max(
    400,
    Math.round((img.naturalHeight || img.height) * scale)
  );

  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  ctx.drawImage(img, 0, 0, cw, ch);

  const mapPt = (lm: RawPoseLandmark | undefined): Point2D | null => {
    if (!lm || (lm.visibility ?? 1) < 0.2) return null;
    return { x: lm.x * cw, y: lm.y * ch };
  };

  const mapped: (Point2D | null)[] = landmarks.map((lm) => mapPt(lm));
  const pairs: [number, number][] = [
    [2, 5],
    [11, 12],
    [11, 23],
    [12, 24],
    [23, 24],
    [11, 13],
    [13, 15],
    [12, 14],
    [14, 16],
    [23, 25],
    [25, 27],
    [27, 31],
    [24, 26],
    [26, 28],
    [28, 32],
  ];

  ctx.save();
  ctx.strokeStyle = "#10B981";
  ctx.lineWidth = 2.2;
  for (const [a, b] of pairs) {
    const pa = mapped[a];
    const pb = mapped[b];
    if (pa && pb) {
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }
  }
  for (const idx of [
    0, 2, 5, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 31, 32,
  ]) {
    const pt = mapped[idx];
    if (pt) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = "#10B981";
      ctx.fill();
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }
  ctx.restore();

  return canvas.toDataURL("image/jpeg", 0.9);
}

// ---------------------------------------------------------------------------
// High-Res Footwear & Eyewear Realism Compositing Pass (Head-to-Toe Finish)
// ---------------------------------------------------------------------------

interface SceneAmbientSample {
  exposure: number;
  tintR: number;
  tintG: number;
  tintB: number;
  shadowAlpha: number;
}

function sampleCanvasRegionAmbient(
  ctx: CanvasRenderingContext2D,
  cw: number,
  ch: number,
  normX: number,
  normY: number,
  normRadius = 0.14,
  lightingFilter = ""
): SceneAmbientSample {
  let avgR = 148;
  let avgG = 148;
  let avgB = 148;
  try {
    const sx = Math.max(0, Math.floor((normX - normRadius) * cw));
    const sy = Math.max(0, Math.floor((normY - normRadius) * ch));
    const sw = Math.max(4, Math.min(cw - sx, Math.floor(normRadius * 2 * cw)));
    const sh = Math.max(4, Math.min(ch - sy, Math.floor(normRadius * 2 * ch)));
    const data = ctx.getImageData(sx, sy, sw, sh).data;
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 32) {
      rSum += data[i];
      gSum += data[i + 1];
      bSum += data[i + 2];
      count += 1;
    }
    if (count > 0) {
      avgR = rSum / count;
      avgG = gSum / count;
      avgB = bSum / count;
    }
  } catch {
    // Fallback neutral ambient
  }

  const lum = 0.299 * avgR + 0.587 * avgG + 0.114 * avgB;
  const exposure = Math.min(1.12, Math.max(0.8, 0.88 + ((lum - 120) / 255) * 0.28));
  const lf = lightingFilter.toLowerCase();
  const baseShadow =
    lf.includes("terang") || lf.includes("cerah") || lf.includes("siang")
      ? 0.38
      : lf.includes("redup") || lf.includes("lembut")
        ? 0.26
        : 0.32;

  return {
    exposure,
    tintR: clampByte(avgR * 0.35 + 165),
    tintG: clampByte(avgG * 0.35 + 165),
    tintB: clampByte(avgB * 0.35 + 165),
    shadowAlpha: baseShadow,
  };
}

function mapNormalizedLandmarkToVton(
  lm: RawPoseLandmark | undefined,
  minVis: number,
  origW: number,
  origH: number,
  vtonW: number,
  vtonH: number,
  tryOnSource: TryOnImageSource
): Point2D | null {
  if (!lm || (lm.visibility ?? 1) < minVis) return null;
  if (lm.x < -0.04 || lm.x > 1.04 || lm.y < -0.04 || lm.y > 1.04) return null;

  // CatVTON applies `resize_and_crop(person_image, (768, 1024))` center-crop
  if (
    tryOnSource === "cat-vton" &&
    origW > 0 &&
    origH > 0 &&
    vtonW > 0 &&
    vtonH > 0
  ) {
    const origAspect = origW / origH;
    const targetAspect = vtonW / vtonH;
    if (Math.abs(origAspect - targetAspect) > 0.02) {
      if (origAspect > targetAspect) {
        const cropW = origH * targetAspect;
        const offsetX = (origW - cropW) * 0.5;
        return {
          x: ((lm.x * origW - offsetX) / cropW) * vtonW,
          y: lm.y * vtonH,
        };
      }
      const cropH = origW / targetAspect;
      const offsetY = (origH - cropH) * 0.5;
      return {
        x: lm.x * vtonW,
        y: ((lm.y * origH - offsetY) / cropH) * vtonH,
      };
    }
  }

  return { x: lm.x * vtonW, y: lm.y * vtonH };
}

/**
 * Draws a smooth, perspective-scaled, shadow-blended single shoe onto a 2x supersampled canvas.
 */
function paintPhotorealisticSingleFoot(
  ctx: CanvasRenderingContext2D,
  shoe: GarmentItem,
  ankle: Point2D,
  heel: Point2D,
  toe: Point2D,
  shinLen: number,
  refShoulderSpan: number,
  outwardSign: number,
  ambient: SceneAmbientSample
): void {
  const rawRgb = parseHexToRgb(shoe.warnaHex, "#F8FAFC");
  const r = clampByte(rawRgb.r * ambient.exposure);
  const g = clampByte(rawRgb.g * ambient.exposure);
  const b = clampByte(rawRgb.b * ambient.exposure);
  const lightUpper = isLightHex(shoe.warnaHex || "#F8FAFC");

  const lower = shoe.nama.toLowerCase();
  const isSlide = lower.includes("sandal") || lower.includes("slide");
  const isClog = lower.includes("crocs") || lower.includes("clog");
  const isFormal =
    shoe.formalitas >= 4 ||
    lower.includes("pantofel") ||
    lower.includes("loafer") ||
    lower.includes("oxford");

  // Anatomically proportional shoe dimensions in 2x supersampled space
  const baseShoeLen = Math.min(
    refShoulderSpan * 0.54,
    Math.max(refShoulderSpan * 0.38, shinLen * 0.44)
  );
  const rawFootVecX = toe.x - heel.x;
  const rawFootVecY = toe.y - heel.y;
  const rawFootHoriz = Math.abs(rawFootVecX);

  // Adaptive foreshortening: standing front-3/4 pose vs angled profile pose
  const profileRatio = Math.min(
    1,
    Math.max(0.32, rawFootHoriz / Math.max(1, baseShoeLen * 0.72))
  );
  const dirSign =
    Math.abs(rawFootVecX) > baseShoeLen * 0.08
      ? Math.sign(rawFootVecX)
      : outwardSign;

  const shoeW = baseShoeLen * (0.64 + 0.36 * profileRatio);
  const shoeH = baseShoeLen * (isSlide ? 0.38 : 0.48);

  // Anchor center slightly below ankle, biased toward toe direction
  const centerX =
    ankle.x * 0.52 + ((heel.x + toe.x) * 0.5) * 0.48 + dirSign * shoeW * 0.08;
  const centerY = Math.max(
    ankle.y + shoeH * 0.42,
    ankle.y * 0.38 + Math.max(heel.y, toe.y) * 0.62
  );
  const tiltRad = Math.max(
    -0.22,
    Math.min(0.22, Math.atan2(rawFootVecY, Math.max(shoeW * 0.6, Math.abs(rawFootVecX))) * 0.28 * dirSign)
  );

  ctx.save();
  ctx.translate(centerX, centerY);
  ctx.rotate(tiltRad);
  // Orient local +X toward toe tip (`dirSign`), -X toward heel
  ctx.scale(dirSign, 1);

  const hw = shoeW * 0.5;
  const hh = shoeH * 0.5;

  // 1. Wide soft ambient floor shadow
  ctx.save();
  ctx.filter = `blur(${Math.max(5, Math.round(shoeH * 0.24))}px)`;
  ctx.fillStyle = `rgba(10, 15, 28, ${(ambient.shadowAlpha * 0.92).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(hw * 0.06, hh * 0.78, hw * 1.08, hh * 0.38, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 2. Crisp ground-contact shadow directly under outsole
  ctx.save();
  ctx.filter = `blur(${Math.max(2, Math.round(shoeH * 0.08))}px)`;
  ctx.fillStyle = `rgba(8, 12, 22, ${Math.min(0.62, ambient.shadowAlpha * 1.55).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(hw * 0.04, hh * 0.72, hw * 0.96, hh * 0.18, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const shadeCol = (k: number, a = 1) =>
    `rgba(${clampByte(r * k)}, ${clampByte(g * k)}, ${clampByte(b * k)}, ${a})`;

  if (isSlide) {
    // Cushioned contoured footbed sole
    const solePath = new Path2D();
    solePath.moveTo(-hw * 0.92, hh * 0.28);
    solePath.bezierCurveTo(-hw * 0.96, hh * 0.72, hw * 0.98, hh * 0.74, hw * 0.98, hh * 0.34);
    solePath.bezierCurveTo(hw * 0.96, hh * 0.08, -hw * 0.88, hh * 0.06, -hw * 0.92, hh * 0.28);
    solePath.closePath();

    ctx.fillStyle = shadeCol(0.78);
    ctx.fill(solePath);

    // Sculpted arched midfoot strap
    const strapPath = new Path2D();
    strapPath.moveTo(-hw * 0.32, hh * 0.34);
    strapPath.bezierCurveTo(-hw * 0.28, -hh * 0.56, hw * 0.44, -hh * 0.54, hw * 0.52, hh * 0.36);
    strapPath.bezierCurveTo(hw * 0.22, hh * 0.48, -hw * 0.1, hh * 0.46, -hw * 0.32, hh * 0.34);
    strapPath.closePath();

    const strapGrad = ctx.createLinearGradient(-hw * 0.3, -hh * 0.55, hw * 0.5, hh * 0.4);
    strapGrad.addColorStop(0, shadeCol(1.12));
    strapGrad.addColorStop(0.55, shadeCol(0.98));
    strapGrad.addColorStop(1, shadeCol(0.74));
    ctx.fillStyle = strapGrad;
    ctx.fill(strapPath);
  } else if (isClog) {
    // Contoured EVA Clog upper + heel band + ventilation ports
    const clogPath = new Path2D();
    clogPath.moveTo(-hw * 0.92, -hh * 0.18);
    clogPath.bezierCurveTo(-hw * 0.62, -hh * 0.78, hw * 0.22, -hh * 0.68, hw * 0.92, hh * 0.04);
    clogPath.bezierCurveTo(hw * 1.04, hh * 0.48, hw * 0.82, hh * 0.72, hw * 0.18, hh * 0.72);
    clogPath.bezierCurveTo(-hw * 0.54, hh * 0.72, -hw * 0.96, hh * 0.56, -hw * 0.92, -hh * 0.18);
    clogPath.closePath();

    const clogGrad = ctx.createLinearGradient(0, -hh * 0.75, 0, hh * 0.72);
    clogGrad.addColorStop(0, shadeCol(1.1));
    clogGrad.addColorStop(0.6, shadeCol(0.96));
    clogGrad.addColorStop(1, shadeCol(0.72));
    ctx.fillStyle = clogGrad;
    ctx.fill(clogPath);

    // Subtle ventilation ports on toe box
    ctx.fillStyle = lightUpper ? "rgba(30, 41, 59, 0.26)" : "rgba(15, 23, 42, 0.45)";
    for (const [vx, vy] of [
      [0.18, -0.06],
      [0.42, 0.04],
      [0.62, 0.15],
    ]) {
      ctx.beginPath();
      ctx.ellipse(hw * vx, hh * vy, hw * 0.075, hh * 0.09, 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Ergonomic Sneaker / Tailored Loafer 3D Bezier Silhouette
    const upperPath = new Path2D();
    upperPath.moveTo(-hw * 0.88, -hh * 0.62); // Heel collar top
    upperPath.bezierCurveTo(
      -hw * 0.52,
      -hh * 0.38,
      -hw * 0.22,
      -hh * 0.82,
      hw * 0.04,
      -hh * 0.72
    ); // Ankle collar to tongue crest
    upperPath.bezierCurveTo(
      hw * 0.36,
      -hh * 0.36,
      hw * 0.78,
      -hh * 0.18,
      hw * 0.96,
      hh * 0.16
    ); // Vamp slope into rounded toe box
    upperPath.bezierCurveTo(
      hw * 1.02,
      hh * 0.42,
      hw * 0.78,
      hh * 0.52,
      hw * 0.12,
      hh * 0.52
    ); // Midsole seam front
    upperPath.bezierCurveTo(
      -hw * 0.48,
      hh * 0.52,
      -hw * 0.94,
      hh * 0.48,
      -hw * 0.94,
      hh * 0.18
    ); // Heel counter base
    upperPath.bezierCurveTo(
      -hw * 0.96,
      -hh * 0.18,
      -hw * 0.94,
      -hh * 0.44,
      -hw * 0.88,
      -hh * 0.62
    );
    upperPath.closePath();

    // 3D directional lighting gradient across shoe upper
    const upperGrad = ctx.createLinearGradient(-hw * 0.9, -hh * 0.75, hw * 0.95, hh * 0.55);
    upperGrad.addColorStop(0, shadeCol(0.84));
    upperGrad.addColorStop(0.38, shadeCol(1.12));
    upperGrad.addColorStop(0.72, shadeCol(1.0));
    upperGrad.addColorStop(1, shadeCol(0.76));
    ctx.fillStyle = upperGrad;
    ctx.fill(upperPath);

    // Soft specular highlight along toe box / leather vamp
    ctx.save();
    ctx.clip(upperPath);
    const specGrad = ctx.createRadialGradient(
      hw * 0.42,
      -hh * 0.04,
      hw * 0.04,
      hw * 0.42,
      -hh * 0.04,
      hw * 0.52
    );
    specGrad.addColorStop(
      0,
      isFormal
        ? "rgba(255, 255, 255, 0.28)"
        : lightUpper
          ? "rgba(255, 255, 255, 0.34)"
          : "rgba(255, 255, 255, 0.16)"
    );
    specGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = specGrad;
    ctx.fillRect(-hw, -hh, shoeW, shoeH);

    // Sneaker quarter overlay & tonal toe-guard seam / Loafer penny saddle
    if (!isFormal) {
      ctx.strokeStyle = lightUpper
        ? "rgba(71, 85, 105, 0.28)"
        : "rgba(255, 255, 255, 0.2)";
      ctx.lineWidth = Math.max(1.4, shoeH * 0.045);
      ctx.beginPath();
      ctx.moveTo(hw * 0.48, hh * 0.48);
      ctx.quadraticCurveTo(hw * 0.54, -hh * 0.06, hw * 0.88, hh * 0.06);
      ctx.stroke();

      // Clean sneaker laces along throat
      ctx.strokeStyle = lightUpper
        ? "rgba(241, 245, 249, 0.92)"
        : "rgba(248, 250, 252, 0.85)";
      ctx.lineWidth = Math.max(1.8, shoeH * 0.065);
      ctx.lineCap = "round";
      for (const t of [0.0, 0.38, 0.75]) {
        const lx = hw * (0.04 + t * 0.28);
        const ly = -hh * (0.48 - t * 0.24);
        ctx.beginPath();
        ctx.moveTo(lx - hw * 0.08, ly + hh * 0.08);
        ctx.lineTo(lx + hw * 0.1, ly - hh * 0.08);
        ctx.stroke();
      }
    } else {
      // Loafer vamp saddle strap
      ctx.strokeStyle = shadeCol(0.64, 0.85);
      ctx.lineWidth = Math.max(2.2, shoeH * 0.1);
      ctx.beginPath();
      ctx.moveTo(hw * 0.06, -hh * 0.46);
      ctx.quadraticCurveTo(hw * 0.18, -hh * 0.05, hw * 0.04, hh * 0.38);
      ctx.stroke();
    }
    ctx.restore();

    // Sculpted outsole / cup-sole
    const solePath = new Path2D();
    solePath.moveTo(-hw * 0.95, hh * 0.22);
    solePath.bezierCurveTo(
      -hw * 0.5,
      hh * 0.48,
      hw * 0.42,
      hh * 0.48,
      hw * 0.98,
      hh * 0.2
    );
    solePath.bezierCurveTo(
      hw * 1.02,
      hh * 0.54,
      hw * 0.78,
      hh * 0.74,
      hw * 0.12,
      hh * 0.74
    );
    solePath.bezierCurveTo(
      -hw * 0.52,
      hh * 0.74,
      -hw * 0.98,
      hh * 0.64,
      -hw * 0.95,
      hh * 0.22
    );
    solePath.closePath();

    const soleGrad = ctx.createLinearGradient(0, hh * 0.2, 0, hh * 0.76);
    if (isFormal) {
      soleGrad.addColorStop(0, "rgb(30, 35, 44)");
      soleGrad.addColorStop(1, "rgb(12, 16, 24)");
    } else {
      const offWhiteR = clampByte(246 * ambient.exposure);
      const offWhiteG = clampByte(245 * ambient.exposure);
      const offWhiteB = clampByte(240 * ambient.exposure);
      soleGrad.addColorStop(0, `rgb(${offWhiteR}, ${offWhiteG}, ${offWhiteB})`);
      soleGrad.addColorStop(
        0.72,
        `rgb(${clampByte(offWhiteR * 0.9)}, ${clampByte(offWhiteG * 0.9)}, ${clampByte(offWhiteB * 0.88)})`
      );
      soleGrad.addColorStop(1, "rgb(148, 163, 184)");
    }
    ctx.fillStyle = soleGrad;
    ctx.fill(solePath);

    // Subtle upper-to-sole welt shadow seam
    ctx.strokeStyle = "rgba(15, 23, 42, 0.24)";
    ctx.lineWidth = Math.max(1.2, shoeH * 0.038);
    ctx.beginPath();
    ctx.moveTo(-hw * 0.93, hh * 0.26);
    ctx.bezierCurveTo(-hw * 0.48, hh * 0.48, hw * 0.42, hh * 0.48, hw * 0.96, hh * 0.22);
    ctx.stroke();
  }

  // 3. Soft trouser-hem-over-ankle ambient occlusion shadow so VTON pants blend naturally over shoe collar
  ctx.save();
  ctx.filter = `blur(${Math.max(3, Math.round(shoeH * 0.14))}px)`;
  ctx.fillStyle = "rgba(15, 23, 42, 0.28)";
  ctx.beginPath();
  ctx.ellipse(-hw * 0.24, -hh * 0.56, hw * 0.54, hh * 0.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.restore();
}

/**
 * Draws smooth, perspective-aligned, shadow-blended Eyewear / Watch / Cap onto a 2x supersampled canvas.
 */
function paintPhotorealisticAccessory(
  ctx: CanvasRenderingContext2D,
  accessory: GarmentItem,
  pts: (Point2D | null)[],
  refShoulderSpan: number,
  ambient: SceneAmbientSample
): void {
  const lower = accessory.nama.toLowerCase();
  const rawRgb = parseHexToRgb(accessory.warnaHex, "#0F172A");
  const r = clampByte(rawRgb.r * ambient.exposure);
  const g = clampByte(rawRgb.g * ambient.exposure);
  const b = clampByte(rawRgb.b * ambient.exposure);
  const frameCol = (k: number, a = 1) =>
    `rgba(${clampByte(r * k)}, ${clampByte(g * k)}, ${clampByte(b * k)}, ${a})`;

  // 1. EYEWEAR (Sunglasses / Optical Glasses) anchored to Eyes (2, 5), Nose (0) & Ears (7, 8)
  if (
    lower.includes("kacamata") ||
    lower.includes("glasses") ||
    lower.includes("sunglass") ||
    lower.includes("uv")
  ) {
    const eA = pts[2];
    const eB = pts[5];
    if (!eA || !eB) return;

    const leftEye = eA.x <= eB.x ? eA : eB;
    const rightEye = eA.x <= eB.x ? eB : eA;
    const dx = rightEye.x - leftEye.x;
    const dy = rightEye.y - leftEye.y;
    const eyeSpan = Math.hypot(dx, dy);
    if (eyeSpan < refShoulderSpan * 0.14 || eyeSpan > refShoulderSpan * 0.95) {
      return;
    }

    const rollRad = Math.max(-0.52, Math.min(0.52, Math.atan2(dy, dx)));
    const nose = pts[0];
    const earA = pts[7];
    const earB = pts[8];
    const leftEar = earA && earB ? (earA.x <= earB.x ? earA : earB) : null;
    const rightEar = earA && earB ? (earA.x <= earB.x ? earB : earA) : null;

    const midX = (leftEye.x + rightEye.x) * 0.5;
    const midY = (leftEye.y + rightEye.y) * 0.5;
    const cx = nose ? midX * 0.84 + nose.x * 0.16 : midX;
    const cy = midY + eyeSpan * 0.08;

    const frameW = eyeSpan * 2.28;
    const lensW = frameW * 0.41;
    const lensH = lensW * 0.74;
    const bridgeHalf = frameW * 0.065;
    const isSunglasses =
      lower.includes("hitam") || lower.includes("uv") || lower.includes("sun");

    // Perspective temple arms behind outer hinges toward ears
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineWidth = Math.max(2.4, eyeSpan * 0.095);
    ctx.strokeStyle = frameCol(0.82, 0.86);
    const cosR = Math.cos(rollRad);
    const sinR = Math.sin(rollRad);
    const leftHingeWorld = {
      x: cx - cosR * (frameW * 0.48) + sinR * (lensH * 0.18),
      y: cy - sinR * (frameW * 0.48) - cosR * (lensH * 0.18),
    };
    const rightHingeWorld = {
      x: cx + cosR * (frameW * 0.48) + sinR * (lensH * 0.18),
      y: cy + sinR * (frameW * 0.48) - cosR * (lensH * 0.18),
    };
    if (leftEar && Math.hypot(leftEar.x - leftHingeWorld.x, leftEar.y - leftHingeWorld.y) < eyeSpan * 1.6) {
      ctx.beginPath();
      ctx.moveTo(leftHingeWorld.x, leftHingeWorld.y);
      ctx.lineTo(
        leftHingeWorld.x * 0.25 + leftEar.x * 0.75,
        leftHingeWorld.y * 0.35 + leftEar.y * 0.65
      );
      ctx.stroke();
    }
    if (rightEar && Math.hypot(rightEar.x - rightHingeWorld.x, rightEar.y - rightHingeWorld.y) < eyeSpan * 1.6) {
      ctx.beginPath();
      ctx.moveTo(rightHingeWorld.x, rightHingeWorld.y);
      ctx.lineTo(
        rightHingeWorld.x * 0.25 + rightEar.x * 0.75,
        rightHingeWorld.y * 0.35 + rightEar.y * 0.65
      );
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rollRad);

    // Facial cast shadow beneath rims & nose bridge
    ctx.save();
    ctx.filter = `blur(${Math.max(2.5, Math.round(eyeSpan * 0.1))}px)`;
    ctx.fillStyle = "rgba(28, 18, 14, 0.26)";
    for (const sign of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(
        sign * (bridgeHalf + lensW * 0.5),
        lensH * 0.18,
        lensW * 0.48,
        lensH * 0.44,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
    ctx.restore();

    // Draw sculpted left & right lenses + acetate/metal rims
    const rimThickness = Math.max(2.4, eyeSpan * 0.105);
    for (const sign of [-1, 1]) {
      const lx = sign === -1 ? -bridgeHalf - lensW : bridgeHalf;
      const ly = -lensH * 0.46;

      const lensPath = new Path2D();
      const rTop = lensH * 0.24;
      const rBot = lensH * 0.42;
      lensPath.roundRect(lx, ly, lensW, lensH, [rTop, rTop, rBot, rBot]);

      if (isSunglasses) {
        const lensGrad = ctx.createLinearGradient(lx, ly, lx + lensW * 0.6, ly + lensH);
        lensGrad.addColorStop(0, "rgba(12, 18, 30, 0.84)");
        lensGrad.addColorStop(0.6, "rgba(22, 32, 48, 0.76)");
        lensGrad.addColorStop(1, "rgba(38, 50, 68, 0.64)");
        ctx.fillStyle = lensGrad;
      } else {
        const clearGrad = ctx.createLinearGradient(lx, ly, lx + lensW, ly + lensH);
        clearGrad.addColorStop(0, "rgba(226, 242, 254, 0.18)");
        clearGrad.addColorStop(1, "rgba(255, 255, 255, 0.05)");
        ctx.fillStyle = clearGrad;
      }
      ctx.fill(lensPath);

      // Subtle diagonal studio sky reflection across lens
      ctx.save();
      ctx.clip(lensPath);
      ctx.strokeStyle = isSunglasses
        ? "rgba(255, 255, 255, 0.24)"
        : "rgba(255, 255, 255, 0.34)";
      ctx.lineWidth = Math.max(2, lensW * 0.12);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(lx + lensW * 0.18, ly + lensH * 0.12);
      ctx.lineTo(lx + lensW * 0.46, ly + lensH * 0.78);
      ctx.stroke();
      ctx.restore();

      // Sculpted outer frame rim
      ctx.strokeStyle = frameCol(1.0);
      ctx.lineWidth = rimThickness;
      ctx.stroke(lensPath);

      // Subtle brow highlight along top rim
      ctx.strokeStyle = "rgba(255, 255, 255, 0.26)";
      ctx.lineWidth = Math.max(1, rimThickness * 0.32);
      ctx.beginPath();
      ctx.moveTo(lx + lensW * 0.16, ly - rimThickness * 0.1);
      ctx.lineTo(lx + lensW * 0.84, ly - rimThickness * 0.1);
      ctx.stroke();
    }

    // Arched keyhole nose bridge + metallic endpiece rivets
    ctx.strokeStyle = frameCol(0.95);
    ctx.lineWidth = rimThickness * 0.95;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-bridgeHalf, -lensH * 0.22);
    ctx.quadraticCurveTo(0, -lensH * 0.38, bridgeHalf, -lensH * 0.22);
    ctx.stroke();

    ctx.fillStyle = "rgba(226, 232, 240, 0.9)";
    for (const sign of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(
        sign * (bridgeHalf + lensW - rimThickness * 0.2),
        -lensH * 0.24,
        Math.max(1.2, rimThickness * 0.34),
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    ctx.restore();
    return;
  }

  // 2. WRISTWATCH (`jam tangan`) anchored to visible Forearm -> Wrist (13->15 or 14->16)
  if (lower.includes("jam") || lower.includes("watch")) {
    const leftArm = pts[13] && pts[15] ? { el: pts[13], wr: pts[15] } : null;
    const rightArm = pts[14] && pts[16] ? { el: pts[14], wr: pts[16] } : null;
    const chosen = leftArm ?? rightArm;
    if (!chosen) return;

    const armAngle = Math.atan2(
      chosen.wr.y - chosen.el.y,
      chosen.wr.x - chosen.el.x
    );
    const bandRadius = Math.max(6, refShoulderSpan * 0.058);

    ctx.save();
    ctx.translate(chosen.wr.x, chosen.wr.y);
    ctx.rotate(armAngle);

    // Soft wrist shadow
    ctx.save();
    ctx.filter = "blur(2.5px)";
    ctx.fillStyle = "rgba(15, 23, 42, 0.28)";
    ctx.beginPath();
    ctx.ellipse(1, 2, bandRadius * 0.85, bandRadius * 1.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Leather / metal strap across wrist
    ctx.fillStyle = frameCol(0.95);
    ctx.beginPath();
    ctx.roundRect(
      -bandRadius * 0.45,
      -bandRadius * 1.38,
      bandRadius * 0.9,
      bandRadius * 2.76,
      bandRadius * 0.28
    );
    ctx.fill();

    // Brushed metallic case & clean dial
    ctx.fillStyle = "#E2E8F0";
    ctx.strokeStyle = "#475569";
    ctx.lineWidth = Math.max(1.2, bandRadius * 0.14);
    ctx.beginPath();
    ctx.arc(0, 0, bandRadius * 0.82, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#F8FAFC";
    ctx.beginPath();
    ctx.arc(0, 0, bandRadius * 0.64, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#0F172A";
    ctx.lineWidth = Math.max(1, bandRadius * 0.12);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-bandRadius * 0.34, -bandRadius * 0.18);
    ctx.moveTo(0, 0);
    ctx.lineTo(bandRadius * 0.28, bandRadius * 0.26);
    ctx.stroke();

    ctx.restore();
    return;
  }

  // 3. BASEBALL CAP (`topi`) anchored above Eyes (2, 5)
  if (lower.includes("topi") || lower.includes("baseball") || lower.includes("cap")) {
    const eA = pts[2];
    const eB = pts[5];
    if (!eA || !eB) return;
    const leftEye = eA.x <= eB.x ? eA : eB;
    const rightEye = eA.x <= eB.x ? eB : eA;
    const eyeSpan = Math.hypot(rightEye.x - leftEye.x, rightEye.y - leftEye.y);
    const midX = (leftEye.x + rightEye.x) * 0.5;
    const midY = (leftEye.y + rightEye.y) * 0.5;
    if (midY < eyeSpan * 1.4) return;

    const rollRad = Math.max(
      -0.4,
      Math.min(0.4, Math.atan2(rightEye.y - leftEye.y, rightEye.x - leftEye.x))
    );
    const crownW = eyeSpan * 2.65;
    const crownH = eyeSpan * 1.55;

    ctx.save();
    ctx.translate(midX, midY - eyeSpan * 0.62);
    ctx.rotate(rollRad);

    // Forehead brim cast shadow
    ctx.save();
    ctx.filter = "blur(4px)";
    ctx.fillStyle = "rgba(15, 23, 42, 0.28)";
    ctx.beginPath();
    ctx.ellipse(0, crownH * 0.16, crownW * 0.52, crownH * 0.18, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Crown dome
    const capGrad = ctx.createLinearGradient(0, -crownH, 0, crownH * 0.2);
    capGrad.addColorStop(0, frameCol(1.12));
    capGrad.addColorStop(1, frameCol(0.8));
    ctx.fillStyle = capGrad;
    ctx.beginPath();
    ctx.moveTo(-crownW * 0.5, 0);
    ctx.bezierCurveTo(
      -crownW * 0.48,
      -crownH * 1.05,
      crownW * 0.48,
      -crownH * 1.05,
      crownW * 0.5,
      0
    );
    ctx.closePath();
    ctx.fill();

    // Curved visor bill
    ctx.fillStyle = frameCol(0.74);
    ctx.beginPath();
    ctx.moveTo(-crownW * 0.52, 0);
    ctx.quadraticCurveTo(0, -crownH * 0.24, crownW * 0.54, 0.04 * crownH);
    ctx.quadraticCurveTo(0, crownH * 0.24, -crownW * 0.52, 0);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }
}

/**
 * High-resolution Head-to-Toe Realism Pass: composites perspective-scaled,
 * shadow-blended Footwear and Eyewear/Accessories onto the returned VTON photo.
 */
async function composeHeadToToeRealismPass(params: {
  vtonImageUrl: string;
  session: FullBodyPhotoSession;
  look: CuratedLookVariation;
  lightingFilter: string;
  tryOnSource: TryOnImageSource;
}): Promise<string> {
  const { vtonImageUrl, session, look, lightingFilter, tryOnSource } = params;
  if (!look.alasKaki && !look.aksesoris) {
    return vtonImageUrl;
  }

  const vtonImg = await loadImageElement(vtonImageUrl);
  const vw = Math.max(320, vtonImg.naturalWidth || vtonImg.width || 768);
  const vh = Math.max(420, vtonImg.naturalHeight || vtonImg.height || 1024);

  const canvas = document.createElement("canvas");
  canvas.width = vw;
  canvas.height = vh;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return vtonImageUrl;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(vtonImg, 0, 0, vw, vh);

  const hasDetectedRaw =
    Array.isArray(session.rawPoseLandmarks) &&
    session.rawPoseLandmarks.length >= 29;
  const landmarksSource = hasDetectedRaw
    ? session.rawPoseLandmarks!
    : vh >= vw * 1.1
      ? session.overlayLandmarks
      : null;

  if (!landmarksSource) return vtonImageUrl;

  const origW = session.preprocessed.width || vw;
  const origH = session.preprocessed.height || vh;

  // Render overlays on a 2x supersampled offscreen canvas for crisp, smooth anti-aliased edges
  const ss = 2;
  const sw = vw * ss;
  const sh = vh * ss;
  const overCanvas = document.createElement("canvas");
  overCanvas.width = sw;
  overCanvas.height = sh;
  const octx = overCanvas.getContext("2d");
  if (!octx) return vtonImageUrl;
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = "high";

  const mappedSS = landmarksSource.map((lm) =>
    mapNormalizedLandmarkToVton(lm, 0.26, origW, origH, sw, sh, tryOnSource)
  );

  const sh11 = mappedSS[11];
  const sh12 = mappedSS[12];
  const refShoulderSpan =
    sh11 && sh12
      ? Math.hypot(sh12.x - sh11.x, sh12.y - sh11.y)
      : sw * 0.22;

  let didCompositeAny = false;

  // A. Perspective-scaled, shadow-blended Footwear Pass at Ankle/Foot coordinates
  if (look.alasKaki) {
    const ank27 = mapNormalizedLandmarkToVton(
      landmarksSource[27],
      0.32,
      origW,
      origH,
      sw,
      sh,
      tryOnSource
    );
    const ank28 = mapNormalizedLandmarkToVton(
      landmarksSource[28],
      0.32,
      origW,
      origH,
      sw,
      sh,
      tryOnSource
    );

    const floorAmbient = sampleCanvasRegionAmbient(
      ctx,
      vw,
      vh,
      0.5,
      0.88,
      0.16,
      lightingFilter
    );

    const sign27 = ank27 && ank28 ? (ank27.x <= ank28.x ? -1 : 1) : -1;
    const sign28 = -sign27;

    const footConfigs = [
      {
        ankle: ank27,
        knee: mappedSS[25],
        heel: mappedSS[29],
        toe: mappedSS[31],
        outSign: sign27,
      },
      {
        ankle: ank28,
        knee: mappedSS[26],
        heel: mappedSS[30],
        toe: mappedSS[32],
        outSign: sign28,
      },
    ];

    for (const fc of footConfigs) {
      // Only composite footwear when ankles are genuinely inside the lower full-body frame
      if (!fc.ankle || fc.ankle.y < sh * 0.54 || fc.ankle.y > sh * 0.985) {
        continue;
      }
      const shinLen = fc.knee
        ? Math.max(sh * 0.09, Math.hypot(fc.ankle.x - fc.knee.x, fc.ankle.y - fc.knee.y))
        : sh * 0.18;
      const resolvedHeel = fc.heel ?? {
        x: fc.ankle.x - fc.outSign * shinLen * 0.05,
        y: Math.min(sh * 0.99, fc.ankle.y + shinLen * 0.12),
      };
      const resolvedToe = fc.toe ?? {
        x: fc.ankle.x + fc.outSign * shinLen * 0.15,
        y: Math.min(sh * 0.994, fc.ankle.y + shinLen * 0.2),
      };

      paintPhotorealisticSingleFoot(
        octx,
        look.alasKaki,
        fc.ankle,
        resolvedHeel,
        resolvedToe,
        shinLen,
        refShoulderSpan,
        fc.outSign,
        floorAmbient
      );
      didCompositeAny = true;
    }
  }

  // B. Perspective-scaled, shadow-blended Eyewear / Accessory Pass
  if (look.aksesoris) {
    const faceNormY = landmarksSource[0]?.y ?? 0.15;
    const faceAmbient = sampleCanvasRegionAmbient(
      ctx,
      vw,
      vh,
      0.5,
      Math.min(0.45, Math.max(0.08, faceNormY)),
      0.12,
      lightingFilter
    );
    paintPhotorealisticAccessory(
      octx,
      look.aksesoris,
      mappedSS,
      refShoulderSpan,
      faceAmbient
    );
    didCompositeAny = true;
  }

  if (!didCompositeAny) return vtonImageUrl;

  // Harmonize subtle scene ambient warmth onto supersampled accessories/shoes
  const sceneGlobal = sampleCanvasRegionAmbient(
    ctx,
    vw,
    vh,
    0.5,
    0.5,
    0.25,
    lightingFilter
  );
  octx.save();
  octx.globalCompositeOperation = "source-atop";
  octx.fillStyle = `rgba(${sceneGlobal.tintR}, ${sceneGlobal.tintG}, ${sceneGlobal.tintB}, 0.06)`;
  octx.fillRect(0, 0, sw, sh);
  octx.restore();

  // Downsample 2x overlay cleanly onto full-res VTON image
  ctx.drawImage(overCanvas, 0, 0, sw, sh, 0, 0, vw, vh);
  return canvas.toDataURL("image/jpeg", 0.95);
}

/**
 * Selects the top 2 high-impact, head-to-toe curated Looks from the user's wardrobe:
 * - Look #1: Smart Casual / Semi-Formal (layered outerwear + collared shirt + tailored pants + footwear + accessory)
 * - Look #2: Streetwear / Kasual Harian (distinct casual top/outer + jeans/pants + footwear + eyewear)
 */
export function buildTwoCuratedLooks(
  items: GarmentItem[],
  cuacaAktif: WeatherCondition
): CuratedLookVariation[] {
  const scenarioPrompts = [
    {
      judul: "Smart Casual / Semi-Formal",
      prompt:
        "Presentasi kuliah atau rapat kantor di ruangan ber-AC, gaya smart casual rapi, tanpa belanja",
      preferAccKeyword: "kacamata",
    },
    {
      judul: "Streetwear / Kasual Harian",
      prompt:
        "Hangout santai jalan siang cerah, gaya kasual streetwear nyaman, tanpa belanja",
      preferAccKeyword: "kacamata",
    },
  ];

  const AccessoriesPool = items.filter((i) => i.kategori === "Aksesoris");
  const ShoesPool = items.filter((i) => i.kategori === "Alas Kaki");
  const TopsPool = items.filter((i) => i.kategori === "Atasan");
  const BottomsPool = items.filter((i) => i.kategori === "Bawahan");
  const OutersPool = items.filter((i) => i.kategori === "Outer");

  const results: CuratedLookVariation[] = [];
  const usedTopIds = new Set<string>();
  const usedBottomIds = new Set<string>();
  const usedCoreSigs = new Set<string>();

  for (let idx = 0; idx < scenarioPrompts.length; idx += 1) {
    if (results.length >= 2) break;
    const sc = scenarioPrompts[idx];
    const ctx = parseStylistPrompt(sc.prompt, cuacaAktif);
    const solved = solveOutfits(ctx, items);

    const candidate =
      solved.solusi.find(
        (sol) =>
          !usedTopIds.has(sol.atasan.id) && !usedBottomIds.has(sol.bawahan.id)
      ) ??
      solved.solusi.find((sol) => {
        const sig = `${sol.atasan.id}|${sol.bawahan.id}|${sol.outer?.id ?? "-"}`;
        return !usedCoreSigs.has(sig);
      });

    if (candidate) {
      const preferredKeyword = idx === 0 ? "jam" : sc.preferAccKeyword;
      const matchedAcc =
        AccessoriesPool.find((a) =>
          a.nama.toLowerCase().includes(preferredKeyword)
        ) ??
        candidate.aksesoris ??
        AccessoriesPool.find((a) =>
          a.nama.toLowerCase().includes("kacamata")
        ) ??
        AccessoriesPool[0] ??
        null;
      const matchedShoe =
        candidate.alasKaki ??
        ShoesPool[idx % Math.max(1, ShoesPool.length)] ??
        null;

      const sig = `${candidate.atasan.id}|${candidate.bawahan.id}|${candidate.outer?.id ?? "-"}`;
      usedCoreSigs.add(sig);
      usedTopIds.add(candidate.atasan.id);
      usedBottomIds.add(candidate.bawahan.id);

      results.push({
        id: `look-${results.length + 1}-${sig}-${matchedShoe?.id ?? "-"}-${matchedAcc?.id ?? "-"}`,
        peringkat: results.length + 1,
        judul: sc.judul,
        skor: candidate.skor,
        atasan: candidate.atasan,
        bawahan: candidate.bawahan,
        outer: candidate.outer,
        alasKaki: matchedShoe,
        aksesoris: matchedAcc,
      });
    }
  }

  let fallbackIdx = 0;
  while (
    results.length < 2 &&
    TopsPool.length > 0 &&
    BottomsPool.length > 0 &&
    fallbackIdx < 8
  ) {
    const top = TopsPool[fallbackIdx % TopsPool.length];
    const bottom = BottomsPool[(fallbackIdx + 1) % BottomsPool.length];
    const outer =
      fallbackIdx === 0 && OutersPool.length > 0 ? OutersPool[0] : null;
    const shoe =
      ShoesPool.length > 0 ? ShoesPool[fallbackIdx % ShoesPool.length] : null;
    const eyewearAcc = AccessoriesPool.find((a) =>
      a.nama.toLowerCase().includes("kacamata")
    );
    const acc =
      results.length === 1 && eyewearAcc
        ? eyewearAcc
        : (AccessoriesPool[fallbackIdx % Math.max(1, AccessoriesPool.length)] ??
          null);

    const sig = `${top.id}|${bottom.id}|${outer?.id ?? "-"}`;
    fallbackIdx += 1;
    if (usedCoreSigs.has(sig) && TopsPool.length > 1) continue;
    usedCoreSigs.add(sig);

    results.push({
      id: `look-${results.length + 1}-${sig}-${shoe?.id ?? "-"}-${acc?.id ?? "-"}-${fallbackIdx}`,
      peringkat: results.length + 1,
      judul:
        results.length === 0
          ? "Smart Casual / Semi-Formal"
          : "Streetwear / Kasual Harian",
      skor: results.length === 0 ? 92 : 88,
      atasan: top,
      bawahan: bottom,
      outer,
      alasKaki: shoe,
      aksesoris: acc,
    });
  }

  return results
    .slice(0, 2)
    .sort((a, b) => b.skor - a.skor)
    .map((item, idx) => ({ ...item, peringkat: idx + 1 }));
}

function GarmentPieceVisual({
  item,
  className = "w-full h-full",
}: {
  item: GarmentItem;
  className?: string;
}) {
  if (item.fotoUrl && item.gunakanFotoAsli) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={item.fotoUrl}
        alt={item.nama}
        className={`${className} object-contain`}
      />
    );
  }
  return (
    <GarmentIllustration
      kategori={item.kategori}
      warnaHex={item.warnaHex}
      motif={item.motif}
      nama={item.nama}
      className={className}
    />
  );
}

/**
 * Editorial 2D Studio Outfit Flat-Lay Preview displayed inside each card by default
 * before AI rendering finishes (and whenever "👕 Desain Outfit 2D" is toggled).
 */
function Outfit2DDesignPreview({
  look,
  recommendedSize,
  hasRealPhoto,
  userThumbUrl,
  showLandmarks,
  poseSkeletonUrl,
}: {
  look: CuratedLookVariation;
  recommendedSize: GarmentSizeLabel;
  hasRealPhoto: boolean;
  userThumbUrl: string;
  showLandmarks: boolean;
  poseSkeletonUrl: string;
}) {
  if (showLandmarks && hasRealPhoto && poseSkeletonUrl) {
    return (
      <div className="relative w-full h-full bg-slate-100 flex items-center justify-center p-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={poseSkeletonUrl}
          alt="Titik Pose Tubuh MediaPipe"
          className="w-full h-full object-contain rounded-xl"
        />
        <span className="pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#0F5132]/90 text-white text-[10px] font-bold shadow-xs">
          <Eye className="w-3 h-3 text-[#A7F3D0]" />
          <span>Titik Pose MediaPipe (Kepala–Kaki)</span>
        </span>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full bg-gradient-to-b from-white via-[#F8FAFC] to-[#F1F5F9] p-3.5 flex flex-col justify-between select-none overflow-hidden">
      {/* Subtle studio flat-lay grid dots */}
      <div
        className="pointer-events-none absolute inset-0 opacity-35"
        style={{
          backgroundImage:
            "radial-gradient(#CBD5E1 1px, transparent 1px)",
          backgroundSize: "16px 16px",
        }}
      />

      {/* Top Row: Photo-ready status pill + Accessory studio card */}
      <div className="relative z-10 flex items-start justify-between gap-2">
        {hasRealPhoto && userThumbUrl ? (
          <div className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full bg-white/95 border border-[#10B981]/35 shadow-2xs">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={userThumbUrl}
              alt="Foto Anda"
              className="w-5 h-5 rounded-full object-cover border border-[#10B981]/40"
            />
            <span className="text-[10px] font-bold text-[#0F5132]">
              Foto Siap • Size {recommendedSize}
            </span>
          </div>
        ) : (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/95 border border-[#E2E8F0] text-[10px] font-bold text-slate-600 shadow-2xs">
            <span>👕 Flat-Lay 2D • Size {recommendedSize}</span>
          </span>
        )}

        {look.aksesoris && (
          <div className="w-16 sm:w-18 rounded-xl bg-white/95 border border-[#E2E8F0] p-1.5 shadow-2xs flex flex-col items-center">
            <div className="w-10 h-9 flex items-center justify-center">
              <GarmentPieceVisual item={look.aksesoris} />
            </div>
            <span className="text-[8.5px] font-bold text-slate-600 truncate max-w-full">
              {look.aksesoris.nama}
            </span>
          </div>
        )}
      </div>

      {/* Center Studio Flat-Lay Composition: Outer + Top above Pants + Footwear */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-center gap-1.5 my-1">
        {/* Upper Garments (Atasan + Layered Outer) */}
        <div className="flex items-center justify-center gap-2 w-full">
          {look.atasan && (
            <div className="flex flex-col items-center bg-white/90 rounded-2xl border border-[#E2E8F0] px-3 py-2 shadow-2xs">
              <div className={look.outer ? "w-24 h-24 sm:w-26 sm:h-26" : "w-30 h-28 sm:w-32 sm:h-30"}>
                <GarmentPieceVisual item={look.atasan} />
              </div>
              <span className="text-[9.5px] font-bold text-[#0F172A] truncate max-w-[7rem]">
                {look.atasan.nama}
              </span>
            </div>
          )}

          {look.outer && (
            <div className="flex flex-col items-center bg-white/95 rounded-2xl border border-[#0F5132]/25 px-3 py-2 shadow-2xs">
              <div className="w-24 h-24 sm:w-26 sm:h-26">
                <GarmentPieceVisual item={look.outer} />
              </div>
              <span className="text-[9.5px] font-bold text-[#0F5132] truncate max-w-[7rem]">
                + {look.outer.nama}
              </span>
            </div>
          )}
        </div>

        {/* Lower Garments (Bawahan + Alas Kaki) */}
        <div className="flex items-end justify-center gap-2.5 w-full">
          {look.bawahan && (
            <div className="flex flex-col items-center bg-white/90 rounded-2xl border border-[#E2E8F0] px-3 py-1.5 shadow-2xs">
              <div className="w-24 h-26 sm:w-26 sm:h-28">
                <GarmentPieceVisual item={look.bawahan} />
              </div>
              <span className="text-[9.5px] font-bold text-[#0F172A] truncate max-w-[7.5rem]">
                {look.bawahan.nama}
              </span>
            </div>
          )}

          {look.alasKaki && (
            <div className="flex flex-col items-center bg-white/95 rounded-2xl border border-[#E2E8F0] px-2.5 py-1.5 shadow-2xs">
              <div className="w-18 h-16 sm:w-20 sm:h-18">
                <GarmentPieceVisual item={look.alasKaki} />
              </div>
              <span className="text-[9px] font-bold text-slate-700 truncate max-w-[6rem]">
                {look.alasKaki.nama}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Subtle Hint */}
      <div className="relative z-10 flex items-center justify-center">
        <span className="px-2.5 py-0.5 rounded-full bg-white/90 border border-[#E2E8F0] text-[10px] font-semibold text-slate-500">
          {hasRealPhoto
            ? "Pratinjau Desain 2D • Klik Render Foto AI untuk transformasi penuh"
            : "Pratinjau Desain Outfit 2D dari Lemari Digital Anda"}
        </span>
      </div>
    </div>
  );
}

export default function FullBodyPhotoStage({
  items,
  cuacaAktif,
  curatedLooks,
  tbCm,
  bbKg,
  recommendedSize,
  onUpdateBodyProfile,
  onApplyLook,
  photoSession,
  onPhotoSessionChange,
  geminiTryOnCache,
  cardCompareModes,
  onChangeCardCompareMode,
  loadingTryOnMap,
  queuedTryOnMap,
  tryOnErrorMap,
  onRenderGeminiLook,
  batchProgress,
  onGenerateAllLooks,
  autoRenderOnUpload,
  onAutoRenderOnUploadChange,
  onOpenLightbox,
}: FullBodyPhotoStageProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [analyzingStatus, setAnalyzingStatus] = useState<string>("");
  const [showLandmarks, setShowLandmarks] = useState<boolean>(false);
  const [poseSkeleton, setPoseSkeleton] = useState<{
    src: string;
    url: string;
  } | null>(null);

  // Per-card manual tab override tied to the rendered image signature so newly rendered AI photos
  // automatically switch from "👕 Desain Outfit 2D" -> "✨ Foto Realistis AI" with zero flicker.
  const [tabOverrides, setTabOverrides] = useState<
    Record<string, { renderedSig: string; mode: "ai" | "2d" }>
  >({});

  // High-res Head-to-Toe composited image cache (VTON + perspective-aligned Footwear & Eyewear)
  const [headToToeMap, setHeadToToeMap] = useState<Record<string, string>>({});

  // Internal Before/After Lightbox Modal state (displays the finished Head-to-Toe composite)
  const [internalLightbox, setInternalLightbox] = useState<{
    look: CuratedLookVariation;
    cacheKey: string;
  } | null>(null);
  const [lightboxMode, setLightboxMode] = useState<"side-by-side" | "slider">(
    "side-by-side"
  );
  const [lightboxSliderPct, setLightboxSliderPct] = useState<number>(50);

  const poseSkeletonUrl =
    showLandmarks &&
    photoSession &&
    poseSkeleton?.src === photoSession.preprocessed.dataUrl
      ? poseSkeleton.url
      : "";

  const computedLooks = useMemo(
    () => buildTwoCuratedLooks(items, cuacaAktif),
    [items, cuacaAktif]
  );
  const looks = curatedLooks ?? computedLooks;
  // Strictly slice to 2 curated looks across both the card list and sequential batch queue
  const displayedLooks = looks.slice(0, 2);

  const hasRealPhoto = Boolean(
    photoSession &&
      !photoSession.isDemoSilhouette &&
      photoSession.preprocessed?.imageBase64
  );

  const displayedCompletedCount = photoSession
    ? displayedLooks.filter((look) =>
        Boolean(
          geminiTryOnCache[
            buildTryOnCacheKey(photoSession.preprocessed.photoKey, look.id)
          ]
        )
      ).length
    : 0;

  const isAnyDisplayedLookBusy = photoSession
    ? displayedLooks.some((look) => {
        const ck = buildTryOnCacheKey(
          photoSession.preprocessed.photoKey,
          look.id
        );
        return Boolean(loadingTryOnMap[ck]) || (queuedTryOnMap?.[ck] ?? 0) > 0;
      })
    : false;

  const isBatchRunning =
    Boolean(batchProgress?.isRunning) || isAnyDisplayedLookBusy;

  // Sequential batch queue (`concurrency: 1` handled by parent queue worker) strictly for `displayedLooks` (max 2)
  const handleBatchGenerateTwoLooks = () => {
    if (!hasRealPhoto || isAnalyzing || isBatchRunning) return;
    void onGenerateAllLooks;
    for (const look of displayedLooks) {
      onRenderGeminiLook(look);
    }
  };

  // Close internal Before/After Lightbox on Escape
  useEffect(() => {
    if (!internalLightbox) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setInternalLightbox(null);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [internalLightbox]);

  // Render optional MediaPipe pose-landmark skeleton preview
  useEffect(() => {
    if (!photoSession || !showLandmarks) return;

    let cancelled = false;
    const srcUrl = photoSession.preprocessed.dataUrl;
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (cancelled) return;
      setPoseSkeleton({
        src: srcUrl,
        url: renderPoseSkeletonOnlyCanvas(img, photoSession.overlayLandmarks),
      });
    };
    img.src = srcUrl;

    return () => {
      cancelled = true;
    };
  }, [photoSession, showLandmarks]);

  // Run High-Res Footwear & Eyewear Realism Pass whenever a VTON result arrives for any displayed Look
  const displayedLookIdsKey = displayedLooks.map((l) => l.id).join("||");
  useEffect(() => {
    if (!hasRealPhoto || !photoSession) return;
    let cancelled = false;

    const tasks = looks.slice(0, 2).map(async (look) => {
      const ck = buildTryOnCacheKey(
        photoSession.preprocessed.photoKey,
        look.id
      );
      const audit = geminiTryOnCache[ck];
      const rawVtonUrl = audit?.generatedImageUrl || audit?.compositeImageUrl;
      if (!audit || !rawVtonUrl) return;

      const finishKey = `${ck}::${rawVtonUrl.slice(-48)}::${look.alasKaki?.id ?? "-"}::${look.aksesoris?.id ?? "-"}`;
      if (headToToeMap[finishKey]) return;

      try {
        const finishedUrl = await composeHeadToToeRealismPass({
          vtonImageUrl: rawVtonUrl,
          session: photoSession,
          look,
          lightingFilter: audit.lightingFilter,
          tryOnSource: audit.tryOnSource,
        });
        if (!cancelled) {
          setHeadToToeMap((prev) =>
            prev[finishKey] ? prev : { ...prev, [finishKey]: finishedUrl }
          );
        }
      } catch {
        if (!cancelled) {
          setHeadToToeMap((prev) =>
            prev[finishKey] ? prev : { ...prev, [finishKey]: rawVtonUrl }
          );
        }
      }
    });

    void Promise.all(tasks);
    return () => {
      cancelled = true;
    };
  }, [
    hasRealPhoto,
    photoSession,
    geminiTryOnCache,
    displayedLookIdsKey,
    looks,
    headToToeMap,
  ]);

  const resolveFinishedAiImage = (
    cacheKey: string,
    look: CuratedLookVariation,
    audit: GeminiTryOnAuditResult | undefined
  ): string | undefined => {
    if (!audit) return undefined;
    const rawVtonUrl = audit.generatedImageUrl || audit.compositeImageUrl;
    if (!rawVtonUrl) return undefined;
    const finishKey = `${cacheKey}::${rawVtonUrl.slice(-48)}::${look.alasKaki?.id ?? "-"}::${look.aksesoris?.id ?? "-"}`;
    return headToToeMap[finishKey] ?? rawVtonUrl;
  };

  const runPreprocessAndPoseDetection = async (
    source: File | string,
    isDemoSilhouette = false
  ) => {
    setIsAnalyzing(true);
    setAnalyzingStatus(
      "Mengoptimalkan foto (maks 768px JPEG) & mendeteksi titik pose kepala hingga mata kaki..."
    );

    try {
      const preprocessed = await preprocessImageForTryOn(source);

      const img = new window.Image();
      img.crossOrigin = "anonymous";
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("Gagal memuat gambar"));
        img.src = preprocessed.dataUrl;
      }).catch(() => {});

      let detectedRawLandmarks: RawPoseLandmark[] | null = null;
      try {
        const vision = await import("@mediapipe/tasks-vision");
        let filesetResolver;
        try {
          filesetResolver = await vision.FilesetResolver.forVisionTasks(
            WASM_CDN_PRIMARY
          );
        } catch {
          filesetResolver = await vision.FilesetResolver.forVisionTasks(
            WASM_CDN_FALLBACK
          );
        }

        let poseLandmarker;
        try {
          poseLandmarker = await vision.PoseLandmarker.createFromOptions(
            filesetResolver,
            {
              baseOptions: { modelAssetPath: POSE_MODEL_URL, delegate: "GPU" },
              runningMode: "IMAGE",
              numPoses: 1,
            }
          );
        } catch {
          poseLandmarker = await vision.PoseLandmarker.createFromOptions(
            filesetResolver,
            {
              baseOptions: { modelAssetPath: POSE_MODEL_URL, delegate: "CPU" },
              runningMode: "IMAGE",
              numPoses: 1,
            }
          );
        }

        const detection = poseLandmarker.detect(img);
        if (detection.landmarks && detection.landmarks.length > 0) {
          detectedRawLandmarks = detection.landmarks[0];
        }
        poseLandmarker.close();
      } catch {
        // Offline / WASM load fallback handled below
      }

      const poseValidation = validatePoseLandmarks(detectedRawLandmarks);
      const hasAccuratePose =
        Boolean(detectedRawLandmarks) &&
        Boolean(detectedRawLandmarks?.[11]) &&
        Boolean(detectedRawLandmarks?.[12]) &&
        poseValidation.isValid;

      const overlayLandmarks =
        hasAccuratePose && detectedRawLandmarks
          ? detectedRawLandmarks
          : buildFallbackProportionalLandmarks();

      const poseNote = hasAccuratePose
        ? "MediaPipe PoseLandmarker mendeteksi mata, bahu, hingga mata kaki — siap merender transformasi ujung kepala hingga kaki!"
        : isDemoSilhouette
          ? "Siluet studio full-body dimuat — siap menguji transformasi Full-Body AI pada 2 Look Utama."
          : "Titik pose memakai penyelarasan proporsional otomatis. Unggah foto seluruh badan dari kepala hingga kaki untuk hasil optimal.";

      onPhotoSessionChange({
        preprocessed,
        rawPoseLandmarks: detectedRawLandmarks,
        overlayLandmarks,
        poseValidation,
        poseNote,
        isDemoSilhouette,
      });
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    void runPreprocessAndPoseDetection(file, false);
    e.target.value = "";
  };

  const handleDownloadImage = (
    look: CuratedLookVariation,
    activeUrl: string | undefined
  ) => {
    if (!activeUrl) return;
    const ext = activeUrl.startsWith("data:image/png")
      ? "png"
      : activeUrl.startsWith("data:image/webp")
        ? "webp"
        : "jpg";
    const link = document.createElement("a");
    if (!activeUrl.startsWith("data:")) {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
    link.download = `wearwise-head-to-toe-ai-look-${look.peringkat}-skor-${look.skor}.${ext}`;
    link.href = activeUrl;
    link.click();
  };

  const handleOpenBeforeAfterModal = (
    look: CuratedLookVariation,
    cacheKey: string
  ) => {
    void onOpenLightbox;
    setInternalLightbox({ look, cacheKey });
    setLightboxSliderPct(50);
  };

  const activeModalData = useMemo(() => {
    if (!internalLightbox || !photoSession) return null;
    const audit = geminiTryOnCache[internalLightbox.cacheKey];
    if (!audit) return null;
    const look = internalLightbox.look;
    const rawVtonUrl = audit.generatedImageUrl || audit.compositeImageUrl;
    const finishKey = `${internalLightbox.cacheKey}::${rawVtonUrl.slice(-48)}::${look.alasKaki?.id ?? "-"}::${look.aksesoris?.id ?? "-"}`;
    const finishedAiUrl = headToToeMap[finishKey] ?? rawVtonUrl;
    const isModalLoading = Boolean(loadingTryOnMap[internalLightbox.cacheKey]);
    const modalQueuePos = queuedTryOnMap?.[internalLightbox.cacheKey] ?? 0;

    const modalItems = [
      { label: "Atasan", item: look.atasan },
      { label: "Outer", item: look.outer },
      { label: "Celana", item: look.bawahan },
      { label: "Sepatu", item: look.alasKaki },
      { label: "Aksesoris", item: look.aksesoris },
    ].filter(
      (entry): entry is { label: string; item: GarmentItem } =>
        Boolean(entry.item)
    );

    return {
      audit,
      look,
      finishedAiUrl,
      originalPhotoUrl: photoSession.preprocessed.dataUrl,
      isModalLoading,
      modalQueuePos,
      modalItems,
    };
  }, [
    internalLightbox,
    photoSession,
    geminiTryOnCache,
    headToToeMap,
    loadingTryOnMap,
    queuedTryOnMap,
  ]);

  return (
    <div className="p-5 sm:p-6 bg-[#F8FAFC] min-h-[460px] space-y-5">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Upload / Header Action Card (flex-col header + flex-wrap action row) */}
      <div className="rounded-2xl bg-white border border-[#E2E8F0] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2 w-full">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full px-3 py-1 inline-block w-fit bg-[#0F5132]/10 text-[#0F5132] text-[11px] font-bold">
                ✨ Full-Body AI Kualitas Tinggi • 2 Look Utama
              </span>

              {hasRealPhoto && photoSession?.preprocessed.wasEnhanced && (
                <span className="rounded-full px-3 py-1 inline-block w-fit bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-semibold">
                  ✨ Pencahayaan &amp; ketajaman foto dioptimalkan otomatis
                </span>
              )}
            </div>

            <h3 className="text-sm sm:text-base font-bold text-[#0F172A] w-full">
              Transformasi Fotorealistis Ujung Kepala hingga Kaki (Head-to-Toe)
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed w-full">
              Memadukan kolase studio resolusi tinggi (768×1024) pada mesin Virtual Try-On berlapis (CatVTON, Kolors &amp; IDM-VTON) untuk mengganti outer, atasan, dan celana, dilengkapi penyelarasan perspektif sepatu serta kacamata.
            </p>
          </div>

          {/* Action Buttons Row */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isAnalyzing}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer disabled:opacity-50 ${
                hasRealPhoto
                  ? "bg-[#F8FAFC] hover:bg-slate-100 border border-[#E2E8F0] text-[#0F172A]"
                  : "bg-[#0F5132] hover:bg-[#0c4128] text-white shadow-xs"
              }`}
            >
              <ImageUp
                className={`w-4 h-4 shrink-0 ${
                  hasRealPhoto ? "text-[#0F5132]" : "text-[#10B981]"
                }`}
              />
              <span>Unggah Foto Full-Body</span>
            </button>

            <button
              type="button"
              onClick={handleBatchGenerateTwoLooks}
              disabled={
                !hasRealPhoto ||
                isAnalyzing ||
                isBatchRunning ||
                displayedLooks.length === 0
              }
              title={
                !hasRealPhoto
                  ? "Silakan unggah foto full-body asli terlebih dahulu"
                  : "Render berurutan 2 Look Utama secara otomatis (concurrency: 1)"
              }
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#0F5132] to-[#059669] hover:from-[#0c4128] hover:to-[#0F5132] disabled:opacity-55 disabled:cursor-not-allowed text-white text-xs font-bold whitespace-nowrap shadow-xs transition-all cursor-pointer"
            >
              {isBatchRunning ? (
                <>
                  <Loader2 className="w-4 h-4 text-[#A7F3D0] animate-spin shrink-0" />
                  <span>
                    Merender AI: {displayedCompletedCount}/
                    {displayedLooks.length} Look...
                  </span>
                </>
              ) : (
                <span>✨ Generate 2 Look Utama</span>
              )}
            </button>

            {onAutoRenderOnUploadChange && (
              <label className="inline-flex items-center gap-2 px-2.5 py-2 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-[11px] font-semibold text-slate-600 hover:text-[#0F172A] select-none cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(autoRenderOnUpload)}
                  onChange={(e) =>
                    onAutoRenderOnUploadChange(e.target.checked)
                  }
                  className="w-3.5 h-3.5 rounded border-slate-300 accent-[#0F5132] cursor-pointer shrink-0"
                />
                <span>Otomatis render 2 Look saat foto diunggah</span>
              </label>
            )}
          </div>

          {!hasRealPhoto && (
            <div
              role="status"
              className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 flex items-center gap-2 text-xs font-semibold text-amber-900"
            >
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                Unggah foto berdiri seluruh badan (kepala hingga kaki) untuk mengaktifkan render Foto Realistis AI pada 2 Desain Outfit di bawah.
              </span>
            </div>
          )}
        </div>

        {/* Body Profile Sizing Bar */}
        <div className="pt-3 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-bold text-slate-600">
              Profil Proporsi Tubuh:
            </span>
            {onUpdateBodyProfile ? (
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] font-semibold text-[#0F172A]">
                  <span className="text-slate-500">TB</span>
                  <input
                    type="number"
                    min={135}
                    max={210}
                    value={tbCm}
                    onChange={(e) =>
                      onUpdateBodyProfile(
                        Number(e.target.value) || tbCm,
                        bbKg
                      )
                    }
                    className="w-14 bg-white border border-[#E2E8F0] rounded-md px-1.5 py-0.5 text-center font-bold text-[#0F172A]"
                  />
                  <span className="text-slate-500">cm</span>
                </label>

                <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] font-semibold text-[#0F172A]">
                  <span className="text-slate-500">BB</span>
                  <input
                    type="number"
                    min={35}
                    max={160}
                    value={bbKg}
                    onChange={(e) =>
                      onUpdateBodyProfile(
                        tbCm,
                        Number(e.target.value) || bbKg
                      )
                    }
                    className="w-14 bg-white border border-[#E2E8F0] rounded-md px-1.5 py-0.5 text-center font-bold text-[#0F172A]"
                  />
                  <span className="text-slate-500">kg</span>
                </label>
              </div>
            ) : (
              <span className="font-semibold text-[#0F172A]">
                {tbCm} cm / {bbKg} kg
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-1 rounded-full bg-[#ECFDF5] border border-[#10B981]/30 text-[11px] font-bold text-[#0F5132]">
              Rekomendasi Ukuran: Size {recommendedSize}
            </span>
            {photoSession && (
              <span className="px-2.5 py-1 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[11px] font-medium text-slate-500">
                {photoSession.preprocessed.width}×{photoSession.preprocessed.height}px • JPEG 80%
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Loading Indicator during Preprocessing & PoseLandmarker Inference */}
      {isAnalyzing && (
        <div className="rounded-2xl bg-white border border-[#E2E8F0] p-10 flex flex-col items-center justify-center text-center gap-3">
          <RefreshCw className="w-7 h-7 text-[#0F5132] animate-spin" />
          <p className="text-sm font-bold text-[#0F172A]">{analyzingStatus}</p>
          <p className="text-xs text-slate-500">
            Menyiapkan 2 kurasi Look terbaik dari ujung kepala hingga kaki...
          </p>
        </div>
      )}

      {/* Initial Compact Upload Dropzone When Real Photo Is Not Uploaded Yet */}
      {!isAnalyzing && !hasRealPhoto && (
        <div
          onClick={() => fileInputRef.current?.click()}
          className="rounded-3xl border-2 border-dashed border-[#0F5132]/30 bg-white hover:bg-[#0F5132]/[0.02] p-6 text-center space-y-2 cursor-pointer transition-colors"
        >
          <div className="w-11 h-11 rounded-2xl bg-[#0F5132]/10 text-[#0F5132] flex items-center justify-center mx-auto">
            <ImageUp className="w-5 h-5" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <p className="text-sm font-bold text-[#0F172A]">
              Ketuk di sini untuk memilih foto berdiri seluruh badan (Full-Body)
            </p>
            <p className="text-xs text-slate-500 leading-relaxed">
              Sambil memilih foto, Anda sudah dapat memeriksa pratinjau <strong>👕 Desain Outfit 2D</strong> untuk 2 Look Utama di bawah ini.
            </p>
          </div>
        </div>
      )}

      {/* 2 HIGH-IMPACT CURATED OUTFIT LOOKS GALLERY */}
      {!isAnalyzing && displayedLooks.length > 0 && (
        <div className="space-y-4">
          {/* Pose Status Row (shown once a real photo is uploaded) */}
          {hasRealPhoto && photoSession && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <p className="text-xs font-semibold text-[#0F5132] flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
                  <span>{photoSession.poseNote}</span>
                </p>

                <button
                  type="button"
                  onClick={() => setShowLandmarks((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                    showLandmarks
                      ? "bg-[#ECFDF5] border-[#10B981] text-[#0F5132]"
                      : "bg-white border-[#E2E8F0] text-slate-700"
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>
                    {showLandmarks
                      ? "Sembunyikan Titik Pose"
                      : "Cek Titik Pose AI"}
                  </span>
                </button>
              </div>

              {!photoSession.poseValidation.isValid && (
                <div
                  role="status"
                  className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-900"
                >
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-bold">
                      Catatan Deteksi Pose (MediaPipe)
                    </p>
                    <p className="leading-relaxed">
                      Sebagian titik sendi kurang terlihat jelas. Pastikan foto menampilkan seluruh badan dari kepala hingga kaki untuk akurasi penyelarasan sepatu &amp; celana yang maksimal.
                    </p>
                  </div>
                </div>
              )}
            </>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-stretch">
            {displayedLooks.map((look) => {
              const cacheKey =
                hasRealPhoto && photoSession
                  ? buildTryOnCacheKey(
                      photoSession.preprocessed.photoKey,
                      look.id
                    )
                  : `preview-${look.id}`;
              const cachedAiResult = hasRealPhoto
                ? geminiTryOnCache[cacheKey]
                : undefined;
              const finishedAiImageUrl = resolveFinishedAiImage(
                cacheKey,
                look,
                cachedAiResult
              );
              const renderedSig = cachedAiResult
                ? (
                    cachedAiResult.generatedImageUrl ||
                    cachedAiResult.compositeImageUrl
                  ).slice(-36)
                : "";

              const isGenerating =
                hasRealPhoto && Boolean(loadingTryOnMap[cacheKey]);
              const queuePosition = hasRealPhoto
                ? (queuedTryOnMap?.[cacheKey] ?? 0)
                : 0;
              const isQueued = !isGenerating && queuePosition > 0;
              const cardError = hasRealPhoto
                ? tryOnErrorMap[cacheKey]
                : undefined;

              // Default to "2d" ("👕 Desain Outfit 2D") before AI rendering finishes,
              // and automatically switch to "ai" ("✨ Foto Realistis AI") once rendered!
              const overrideEntry = tabOverrides[cacheKey];
              const activeTabMode: "ai" | "2d" = finishedAiImageUrl
                ? overrideEntry && overrideEntry.renderedSig === renderedSig
                  ? overrideEntry.mode
                  : cardCompareModes[cacheKey] === "2d"
                    ? "2d"
                    : "ai"
                : "2d";

              const isShowingAi =
                Boolean(finishedAiImageUrl) && activeTabMode === "ai";

              const canOpenBeforeAfter =
                hasRealPhoto &&
                isShowingAi &&
                Boolean(finishedAiImageUrl) &&
                !isGenerating &&
                !isQueued;

              const isTop1 = look.peringkat === 1;
              const outfitSlots = [
                { label: "Atasan", item: look.atasan },
                { label: "Outer", item: look.outer },
                { label: "Celana", item: look.bawahan },
                { label: "Sepatu", item: look.alasKaki },
                { label: "Aksesoris", item: look.aksesoris },
              ].filter(
                (entry): entry is { label: string; item: GarmentItem } =>
                  Boolean(entry.item)
              );

              return (
                <article
                  key={look.id}
                  className={`h-full flex flex-col rounded-2xl bg-white border overflow-hidden transition-all ${
                    isTop1
                      ? "border-[#F59E0B] ring-1 ring-[#F59E0B]/30 shadow-sm"
                      : "border-[#E2E8F0]"
                  }`}
                >
                  {/* Card Header: Look # & Score S */}
                  <div
                    className={`px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between gap-2 ${
                      isTop1 ? "bg-[#F59E0B]/10" : "bg-[#F8FAFC]"
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                          isTop1
                            ? "bg-[#F59E0B] text-white"
                            : "bg-white border border-[#E2E8F0] text-slate-700"
                        }`}
                      >
                        {isTop1 && <Award className="w-3.5 h-3.5" />}
                        Look #{look.peringkat}
                      </span>

                      {cachedAiResult && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#ECFDF5] border border-[#10B981]/30 text-[11px] font-bold text-[#0F5132]">
                          <Sparkles className="w-3 h-3 text-[#10B981]" />
                          Fit {cachedAiResult.fitScore}%
                        </span>
                      )}
                    </div>

                    <span className="px-2.5 py-0.5 rounded-lg bg-[#0F5132] text-white text-xs font-extrabold">
                      Skor S: {look.skor}/100
                    </span>
                  </div>

                  {/* Pill Toggle: "✨ Foto Realistis AI" vs. "👕 Desain Outfit 2D" */}
                  <div className="px-3.5 py-2 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between gap-2">
                    <div className="inline-flex flex-1 items-center p-0.5 rounded-xl bg-white border border-[#E2E8F0]">
                      <button
                        type="button"
                        disabled={
                          !finishedAiImageUrl &&
                          (!hasRealPhoto || isGenerating || isQueued)
                        }
                        onClick={() => {
                          if (finishedAiImageUrl) {
                            setTabOverrides((prev) => ({
                              ...prev,
                              [cacheKey]: {
                                renderedSig,
                                mode: "ai",
                              },
                            }));
                            onChangeCardCompareMode(cacheKey, "ai");
                          } else if (hasRealPhoto && !isGenerating && !isQueued) {
                            onRenderGeminiLook(look);
                          }
                        }}
                        title={
                          finishedAiImageUrl
                            ? "Tampilkan Foto Realistis AI (Head-to-Toe)"
                            : hasRealPhoto
                              ? "Klik untuk mulai merender Foto Realistis AI"
                              : "Unggah foto full-body terlebih dahulu untuk merender AI"
                        }
                        className={`flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                          isShowingAi
                            ? "bg-[#0F5132] text-white shadow-2xs"
                            : "text-slate-600 hover:text-[#0F172A]"
                        }`}
                      >
                        <span>✨ Foto Realistis AI</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setTabOverrides((prev) => ({
                            ...prev,
                            [cacheKey]: {
                              renderedSig,
                              mode: "2d",
                            },
                          }));
                          onChangeCardCompareMode(cacheKey, "2d");
                        }}
                        className={`flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                          !isShowingAi
                            ? "bg-[#0F5132] text-white shadow-2xs"
                            : "text-slate-600 hover:text-[#0F172A]"
                        }`}
                      >
                        <span>👕 Desain Outfit 2D</span>
                      </button>
                    </div>
                  </div>

                  {/* Card Viewport: Photorealistic Head-to-Toe AI Photo OR Clean 2D Outfit Design Preview */}
                  <div
                    onClick={
                      canOpenBeforeAfter
                        ? () => handleOpenBeforeAfterModal(look, cacheKey)
                        : undefined
                    }
                    role={canOpenBeforeAfter ? "button" : undefined}
                    tabIndex={canOpenBeforeAfter ? 0 : undefined}
                    onKeyDown={
                      canOpenBeforeAfter
                        ? (e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              handleOpenBeforeAfterModal(look, cacheKey);
                            }
                          }
                        : undefined
                    }
                    title={
                      canOpenBeforeAfter
                        ? "Klik untuk membuka perbandingan Foto Asli vs. Hasil AI"
                        : undefined
                    }
                    className={`group relative h-88 sm:h-96 bg-slate-100 flex items-center justify-center overflow-hidden border-b border-[#E2E8F0] ${
                      canOpenBeforeAfter ? "cursor-zoom-in" : ""
                    }`}
                  >
                    {isShowingAi && finishedAiImageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={finishedAiImageUrl}
                        alt={`Foto Realistis AI Look ${look.peringkat} - ${look.judul}`}
                        className={`w-full h-full object-contain transition-transform duration-200 ${
                          canOpenBeforeAfter ? "group-hover:scale-[1.02]" : ""
                        }`}
                      />
                    ) : (
                      <Outfit2DDesignPreview
                        look={look}
                        recommendedSize={recommendedSize}
                        hasRealPhoto={hasRealPhoto}
                        userThumbUrl={photoSession?.preprocessed.dataUrl ?? ""}
                        showLandmarks={showLandmarks}
                        poseSkeletonUrl={poseSkeletonUrl}
                      />
                    )}

                    {/* Ambient Lighting Tag on Rendered AI Photo */}
                    {isShowingAi &&
                      cachedAiResult &&
                      !isGenerating &&
                      !isQueued && (
                        <span className="pointer-events-none absolute top-2.5 left-2.5 max-w-[72%] truncate inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-900/75 backdrop-blur-xs text-white text-[10px] font-semibold shadow-2xs">
                          <Sun className="w-3 h-3 text-[#F59E0B] shrink-0" />
                          <span className="truncate">
                            {cachedAiResult.lightingFilter}
                          </span>
                        </span>
                      )}

                    {/* Before/After Lightbox Hint Pill */}
                    {canOpenBeforeAfter && (
                      <span className="pointer-events-none absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900/80 group-hover:bg-[#0F5132] backdrop-blur-xs text-white text-[10px] font-bold shadow-xs transition-colors">
                        <Maximize2 className="w-3 h-3 text-[#10B981] shrink-0" />
                        <span>Foto Asli vs. AI</span>
                      </span>
                    )}

                    {/* Queue Waiting Overlay */}
                    {isQueued && (
                      <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-[1.5px] flex flex-col items-center justify-center p-4 text-center gap-2 text-white z-20">
                        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-900/85 border border-white/20 text-xs font-bold shadow-sm">
                          <Clock className="w-3.5 h-3.5 text-[#F59E0B] animate-pulse shrink-0" />
                          <span>Antrean Render AI #{queuePosition}</span>
                        </div>
                        <p className="text-[11px] text-slate-100 leading-snug max-w-[15rem]">
                          Diproses berurutan (concurrency: 1) demi menjaga kualitas penuh GPU AI...
                        </p>
                      </div>
                    )}

                    {/* Active High-Fidelity Full-Body VTON Rendering Overlay */}
                    {isGenerating && (
                      <div className="absolute inset-0 bg-slate-900/65 backdrop-blur-[2px] flex flex-col items-center justify-center p-4 text-center gap-2.5 text-white z-20">
                        <Loader2 className="w-7 h-7 text-[#10B981] animate-spin" />
                        <p className="text-xs font-bold">
                          Merender Kualitas Tinggi Head-to-Toe AI...
                        </p>
                        <p className="text-[11px] text-slate-200 leading-snug max-w-[16.5rem]">
                          Mengganti lapisan outer, atasan &amp; celana ukuran{" "}
                          {recommendedSize} serta menyelaraskan sepatu &amp; kacamata...
                        </p>
                      </div>
                    )}

                    {/* Download Button on Viewport */}
                    {finishedAiImageUrl && !isGenerating && !isQueued && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDownloadImage(look, finishedAiImageUrl);
                        }}
                        title="Unduh Foto Realistis AI (Head-to-Toe)"
                        className="absolute bottom-2.5 right-2.5 z-10 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/95 hover:bg-white border border-[#E2E8F0] text-[#0F172A] text-[11px] font-bold shadow-xs cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5 text-[#0F5132]" />
                        <span>Unduh AI</span>
                      </button>
                    )}
                  </div>

                  {/* Card Footer: Head-to-Toe Item Chips, Error Banner, Styling Verdict & Stacked Buttons */}
                  <div className="p-4 flex-1 flex flex-col justify-between gap-3.5">
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-sm font-bold text-[#0F172A] truncate">
                          {look.judul}
                        </h4>
                        <span className="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#F8FAFC] border border-[#E2E8F0] text-slate-600">
                          Size {recommendedSize}
                        </span>
                      </div>

                      {/* Head-to-Toe Garment Swatch Chips */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {outfitSlots.map(({ label, item }) => (
                          <span
                            key={`${look.id}-${label}-${item.id}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-[10px] font-semibold text-slate-700"
                          >
                            <span
                              className="w-2 h-2 rounded-full border border-slate-300 shrink-0"
                              style={{ backgroundColor: item.warnaHex }}
                            />
                            <strong className="text-[#0F5132]">{label}:</strong>
                            <span className="truncate max-w-[7.5rem]">
                              {item.nama}
                            </span>
                          </span>
                        ))}
                      </div>

                      {/* Clean Error Banner when GPU is busy or unreachable */}
                      {cardError && !isGenerating && !isQueued && (
                        <div
                          role="alert"
                          className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-rose-900"
                        >
                          <div className="flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <p className="text-xs font-bold text-rose-950">
                                Kendala Render AI Virtual Try-On
                              </p>
                              <p className="text-[11px] text-rose-800 leading-relaxed break-words">
                                {cardError}
                              </p>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Sleek Audit AI Stylist Verdict Badge */}
                      {cachedAiResult && (
                        <div className="rounded-xl bg-gradient-to-br from-[#ECFDF5] via-[#F8FAFC] to-white border border-[#10B981]/35 p-3 space-y-1.5 shadow-2xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#0F5132]">
                              <Sparkles className="w-3 h-3 text-[#10B981] shrink-0" />
                              <span>Audit AI Stylist</span>
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-[#0F5132] text-white text-[10px] font-extrabold">
                              Skor Fit: {cachedAiResult.fitScore}/100
                            </span>
                          </div>
                          <p className="text-[11px] font-medium text-[#0F172A] leading-relaxed">
                            {cachedAiResult.stylingVerdict}
                          </p>
                          {cachedAiResult.tryOnStatusNote && (
                            <p className="text-[10px] leading-snug rounded-lg px-2 py-1 bg-[#0F5132]/5 text-[#0F5132]">
                              {cachedAiResult.tryOnStatusNote}
                              {(look.alasKaki || look.aksesoris) &&
                                " Sepatu & aksesoris telah diselaraskan dari kepala hingga kaki."}
                            </p>
                          )}
                          <p className="text-[10px] text-slate-600 leading-snug pt-1 border-t border-[#10B981]/15">
                            <strong className="text-[#0F5132]">Jatuh Kain:</strong>{" "}
                            {cachedAiResult.fabricDrapeNote}
                          </p>
                        </div>
                      )}
                    </div>

                    {/* Full-Width Stacked Card Action Buttons */}
                    <div className="mt-auto flex flex-col gap-2 w-full">
                      {!hasRealPhoto && (
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="w-full py-2 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-[11px] font-bold transition-colors cursor-pointer"
                        >
                          Unggah Foto Full-Body untuk Merender AI
                        </button>
                      )}

                      {!cachedAiResult ? (
                        cardError ? (
                          <button
                            type="button"
                            disabled={!hasRealPhoto || isGenerating || isQueued}
                            onClick={() =>
                              onRenderGeminiLook(look, { forceRetry: true })
                            }
                            className="w-full py-2.5 px-3 rounded-xl bg-white hover:bg-rose-50 disabled:opacity-55 disabled:cursor-not-allowed border border-rose-300 text-rose-950 text-xs font-bold whitespace-nowrap transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                          >
                            <span>🔄 Ulangi Render</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={!hasRealPhoto || isGenerating || isQueued}
                            onClick={() => onRenderGeminiLook(look)}
                            className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-[#0F5132] to-[#116943] hover:from-[#0c4128] hover:to-[#0F5132] disabled:opacity-55 disabled:cursor-not-allowed text-white text-xs font-bold whitespace-nowrap shadow-2xs transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            {isGenerating ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                                <span>Merender Foto AI...</span>
                              </>
                            ) : isQueued ? (
                              <>
                                <Clock className="w-3.5 h-3.5 text-[#A7F3D0] shrink-0" />
                                <span>Dalam Antrean AI (#{queuePosition})...</span>
                              </>
                            ) : (
                              <span>✨ Render Foto Realistis AI</span>
                            )}
                          </button>
                        )
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={isGenerating || isQueued}
                            onClick={() =>
                              handleOpenBeforeAfterModal(look, cacheKey)
                            }
                            className="w-full py-2 px-3 rounded-xl bg-[#0F5132] hover:bg-[#0c4128] disabled:opacity-55 text-white text-xs font-bold whitespace-nowrap transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Maximize2 className="w-3.5 h-3.5 text-[#A7F3D0] shrink-0" />
                            <span>Bandingkan Foto Asli vs. AI</span>
                          </button>

                          <button
                            type="button"
                            disabled={!hasRealPhoto || isGenerating || isQueued}
                            onClick={() =>
                              onRenderGeminiLook(look, { forceRetry: true })
                            }
                            title="Render ulang Look ini di GPU AI"
                            className="w-full py-2 px-3 rounded-xl bg-[#F8FAFC] hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed border border-[#E2E8F0] text-slate-700 text-xs font-bold whitespace-nowrap transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            {isGenerating ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                                <span>Merender Ulang AI...</span>
                              </>
                            ) : (
                              <span>🔄 Ulangi Render</span>
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={isGenerating || isQueued}
                            onClick={() =>
                              handleDownloadImage(look, finishedAiImageUrl)
                            }
                            className="w-full py-2 px-3 rounded-xl bg-[#ECFDF5] hover:bg-[#10B981]/20 disabled:opacity-60 border border-[#10B981]/40 text-[#0F5132] text-xs font-bold whitespace-nowrap transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5 shrink-0" />
                            <span>Unduh Hasil AI</span>
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          onApplyLook({
                            Atasan: look.atasan?.id ?? null,
                            Bawahan: look.bawahan?.id ?? null,
                            Outer: look.outer?.id ?? null,
                            "Alas Kaki": look.alasKaki?.id ?? null,
                            Aksesoris: look.aksesoris?.id ?? null,
                          })
                        }
                        className="w-full py-2 px-3 rounded-xl bg-[#F8FAFC] hover:bg-slate-100 border border-[#E2E8F0] text-[#0F172A] text-xs font-bold whitespace-nowrap transition-colors cursor-pointer"
                      >
                        Pakai Look Ini di Studio
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* BEFORE VS. AFTER (FOTO ASLI VS. HASIL AI HEAD-TO-TOE) LIGHTBOX MODAL */}
      {activeModalData && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Perbandingan Foto Asli vs. Hasil AI"
          onClick={() => setInternalLightbox(null)}
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl rounded-3xl bg-white border border-[#E2E8F0] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
          >
            {/* Modal Header */}
            <div className="px-4 sm:px-6 py-4 border-b border-[#E2E8F0] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#0F5132] text-white text-[11px] font-bold">
                    <Maximize2 className="w-3 h-3 text-[#10B981]" />
                    <span>Foto Asli vs. Hasil AI (Head-to-Toe)</span>
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-white border border-[#E2E8F0] text-[11px] font-bold text-[#0F172A]">
                    Look #{activeModalData.look.peringkat} • Skor S:{" "}
                    {activeModalData.look.skor}/100
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-[#ECFDF5] border border-[#10B981]/30 text-[11px] font-bold text-[#0F5132]">
                    Skor Fit AI: {activeModalData.audit.fitScore}/100
                  </span>
                </div>
                <h3 className="text-sm sm:text-base font-bold text-[#0F172A]">
                  {activeModalData.look.judul}
                </h3>
              </div>

              <div className="flex items-center gap-2">
                <div className="inline-flex items-center p-0.5 rounded-xl bg-white border border-[#E2E8F0]">
                  <button
                    type="button"
                    onClick={() => setLightboxMode("side-by-side")}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      lightboxMode === "side-by-side"
                        ? "bg-[#0F5132] text-white"
                        : "text-slate-600 hover:text-[#0F172A]"
                    }`}
                  >
                    <Columns2 className="w-3.5 h-3.5" />
                    <span>Berdampingan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLightboxMode("slider")}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      lightboxMode === "slider"
                        ? "bg-[#0F5132] text-white"
                        : "text-slate-600 hover:text-[#0F172A]"
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Slider Geser</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setInternalLightbox(null)}
                  aria-label="Tutup jendela perbandingan"
                  className="p-2 rounded-xl bg-white hover:bg-slate-100 border border-[#E2E8F0] text-slate-600 hover:text-[#0F172A] transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="p-4 sm:p-6 overflow-y-auto space-y-4 bg-white">
              {lightboxMode === "side-by-side" ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* BEFORE: FOTO ASLI */}
                  <div className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] overflow-hidden flex flex-col">
                    <div className="px-3.5 py-2 border-b border-[#E2E8F0] bg-white flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-700">
                        Foto Asli (Sebelum)
                      </span>
                      <span className="text-[10px] font-semibold text-slate-400">
                        Input Pengguna
                      </span>
                    </div>
                    <div className="h-80 sm:h-96 flex items-center justify-center p-2 bg-slate-100">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={activeModalData.originalPhotoUrl}
                        alt="Foto Asli Sebelum Virtual Try-On"
                        className="max-w-full max-h-full object-contain rounded-lg"
                      />
                    </div>
                  </div>

                  {/* AFTER: HASIL AI HEAD-TO-TOE */}
                  <div className="rounded-2xl border border-[#10B981]/45 bg-[#ECFDF5]/30 overflow-hidden flex flex-col">
                    <div className="px-3.5 py-2 border-b border-[#10B981]/30 bg-[#ECFDF5] flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#0F5132]">
                        <Sparkles className="w-3.5 h-3.5 text-[#10B981]" />
                        <span>Hasil AI Head-to-Toe (Sesudah)</span>
                      </span>
                      <span className="truncate text-[10px] font-semibold text-[#0F5132]">
                        {activeModalData.audit.lightingFilter}
                      </span>
                    </div>
                    <div className="relative h-80 sm:h-96 flex items-center justify-center p-2 bg-slate-100">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={activeModalData.finishedAiUrl}
                        alt={`Hasil AI Look #${activeModalData.look.peringkat}`}
                        className="max-w-full max-h-full object-contain rounded-lg"
                      />
                      {(activeModalData.isModalLoading ||
                        activeModalData.modalQueuePos > 0) && (
                        <div className="absolute inset-0 bg-slate-900/55 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2 text-white p-4 text-center">
                          <Loader2 className="w-7 h-7 text-[#10B981] animate-spin" />
                          <p className="text-xs font-bold">
                            {activeModalData.isModalLoading
                              ? "Merender Ulang Foto Realistis AI..."
                              : `Menunggu Antrean GPU (#${activeModalData.modalQueuePos})...`}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                /* INTERACTIVE SPLIT SLIDER VIEW */
                <div className="space-y-3">
                  <div className="relative h-88 sm:h-[420px] rounded-2xl border border-[#E2E8F0] bg-slate-100 overflow-hidden select-none">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={activeModalData.finishedAiUrl}
                      alt={`Hasil AI Look #${activeModalData.look.peringkat}`}
                      className="absolute inset-0 w-full h-full object-contain"
                    />
                    <div
                      className="absolute inset-0 overflow-hidden"
                      style={{
                        clipPath: `inset(0 ${100 - lightboxSliderPct}% 0 0)`,
                      }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={activeModalData.originalPhotoUrl}
                        alt="Foto Asli Sebelum Virtual Try-On"
                        className="w-full h-full object-contain bg-slate-100"
                      />
                    </div>

                    <div
                      className="pointer-events-none absolute inset-y-0 w-0.5 bg-[#10B981] shadow-[0_0_8px_rgba(16,185,129,0.8)]"
                      style={{ left: `${lightboxSliderPct}%` }}
                    />

                    <span className="pointer-events-none absolute top-3 left-3 px-2.5 py-1 rounded-full bg-slate-900/75 text-white text-[11px] font-bold">
                      Foto Asli
                    </span>
                    <span className="pointer-events-none absolute top-3 right-3 px-2.5 py-1 rounded-full bg-[#0F5132]/90 text-white text-[11px] font-bold">
                      Hasil AI Head-to-Toe
                    </span>
                  </div>

                  <div className="flex items-center gap-3 px-1">
                    <span className="text-xs font-semibold text-slate-600 shrink-0">
                      Foto Asli
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={lightboxSliderPct}
                      onChange={(e) =>
                        setLightboxSliderPct(Number(e.target.value))
                      }
                      aria-label="Geser perbandingan Foto Asli dan Hasil AI"
                      className="w-full accent-[#0F5132] cursor-pointer"
                    />
                    <span className="text-xs font-bold text-[#0F5132] shrink-0">
                      Hasil AI
                    </span>
                  </div>
                </div>
              )}

              {/* Outfit Layer Chips + Styling Verdict */}
              <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  {activeModalData.modalItems.map(({ label, item }) => (
                    <span
                      key={`modal-${label}-${item.id}`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white border border-[#E2E8F0] text-[11px] font-semibold text-[#0F172A]"
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-slate-300 shrink-0"
                        style={{ backgroundColor: item.warnaHex }}
                      />
                      <strong className="text-[#0F5132]">{label}:</strong>
                      <span>{item.nama}</span>
                    </span>
                  ))}
                </div>

                <p className="text-xs text-[#0F172A] leading-relaxed">
                  <strong className="text-[#0F5132]">
                    Verdict AI Stylist:
                  </strong>{" "}
                  {activeModalData.audit.stylingVerdict}
                </p>
                <p className="text-[11px] text-slate-600 leading-snug">
                  <strong className="text-[#0F5132]">Jatuh Kain:</strong>{" "}
                  {activeModalData.audit.fabricDrapeNote}
                </p>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-4 sm:px-6 py-3.5 border-t border-[#E2E8F0] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={() => setInternalLightbox(null)}
                className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 border border-[#E2E8F0] text-xs font-bold text-slate-700 transition-colors cursor-pointer"
              >
                Tutup
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={
                    activeModalData.isModalLoading ||
                    activeModalData.modalQueuePos > 0
                  }
                  onClick={() =>
                    onRenderGeminiLook(activeModalData.look, {
                      forceRetry: true,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 disabled:opacity-50 border border-[#E2E8F0] text-slate-700 text-xs font-bold transition-colors cursor-pointer"
                >
                  <span>🔄 Ulangi Render</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    handleDownloadImage(
                      activeModalData.look,
                      activeModalData.finishedAiUrl
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F5132] hover:bg-[#0c4128] text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4 text-[#10B981]" />
                  <span>Unduh Hasil AI</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
