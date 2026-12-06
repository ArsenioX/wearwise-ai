"use client";

import React, {
  useState,
  useRef,
  useMemo,
  useEffect,
  useCallback,
} from "react";
import { Client } from "@gradio/client";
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
  getColorNameFromHex,
  type GarmentCategory,
  type GarmentItem,
  type WeatherCondition,
} from "@/context/WardrobeContext";
import { type GarmentSizeLabel } from "@/lib/bodyProfile";
import { parseStylistPrompt, solveOutfits } from "@/lib/stylistEngine";
import { isLightHex, type Point2D } from "@/lib/poseOutfitOverlay";
import type { GeminiTryOnResponsePayload } from "@/app/api/gemini-tryon/route";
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
  | "oot-diffusion"
  | "idm-vton";

export interface GeminiTryOnAuditResult {
  /** Final head-to-toe photorealistic try-on image (VTON + perspective-aligned Shoes & Eyewear). */
  compositeImageUrl: string;
  /** Raw VTON image returned by Hugging Face Full-Body VTON Space. */
  generatedImageUrl: string;
  tryOnSource: TryOnImageSource;
  tryOnStatusNote: string;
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

// Direct browser-to-Hugging-Face 3-minute (180s) timeout per Space (unrestricted by Vercel 60s limit)
const BROWSER_SPACE_TIMEOUT_MS = 180_000;
const HF_KOLORS_SPACE = "Kwai-Kolors/Kolors-Virtual-Try-On";
const HF_OOTD_SPACE = "levihsu/OOTDiffusion";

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
    img.onerror = () => reject(new Error("Gagal memuat gambar"));
    img.src = src;
  });
}

async function loadOptionalGarmentPhoto(
  item: GarmentItem | null
): Promise<HTMLImageElement | null> {
  if (!item?.fotoUrl || !item.gunakanFotoAsli) return null;
  try {
    return await loadImageElement(item.fotoUrl);
  } catch {
    return null;
  }
}

function dataUrlToFile(dataUrl: string, filename: string): File {
  const commaIdx = dataUrl.indexOf(",");
  const header = commaIdx >= 0 ? dataUrl.slice(0, commaIdx) : "";
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const mimeMatch = header.match(/data:([^;]+);/i);
  const mime = mimeMatch?.[1] || "image/jpeg";
  const binStr = window.atob(base64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i += 1) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return new File([bytes], filename, { type: mime });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Gagal membaca Blob hasil VTON"));
      }
    };
    reader.onerror = () => reject(new Error("Gagal mengonversi Blob hasil VTON"));
    reader.readAsDataURL(blob);
  });
}

function withBrowserTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(
        new Error(
          `${label} melebihi batas waktu ${Math.round(ms / 1000)} detik`
        )
      );
    }, ms);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err: unknown) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function formatElapsedId(sec: number): string {
  if (sec < 60) return `${sec} dtk`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s < 10 ? `0${s}` : s}d`;
}

// ---------------------------------------------------------------------------
// High-Res (768x1024) Browser Studio Full-Outfit Collage Blob Generator
// (Upper half: Outer layered visibly over Top; Lower half: Pants/Trousers)
// ---------------------------------------------------------------------------

function paintStudioCollageShape(
  ctx: CanvasRenderingContext2D,
  path: Path2D,
  item: GarmentItem,
  photo: HTMLImageElement | null,
  bbox: { x: number; y: number; w: number; h: number },
  isPants = false,
  shadowBlur = 18
): void {
  const { r, g, b } = parseHexToRgb(item.warnaHex, "#475569");
  const light = isLightHex(item.warnaHex || "#FFFFFF");
  const shade = (k: number) =>
    `rgb(${clampByte(r * k)}, ${clampByte(g * k)}, ${clampByte(b * k)})`;

  // Soft studio contact shadow onto #FFFFFF canvas
  ctx.save();
  ctx.shadowColor = "rgba(15, 23, 42, 0.12)";
  ctx.shadowBlur = shadowBlur;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = shade(1);
  ctx.fill(path);
  ctx.restore();

  ctx.save();
  ctx.clip(path);

  if (photo && photo.naturalWidth > 0) {
    try {
      ctx.drawImage(photo, bbox.x, bbox.y, bbox.w, bbox.h);
    } catch {
      ctx.fillStyle = shade(1);
      ctx.fillRect(bbox.x, bbox.y, bbox.w, bbox.h);
    }
  } else {
    ctx.fillStyle = shade(1);
    ctx.fillRect(bbox.x, bbox.y, bbox.w, bbox.h);

    // Subtle woven textile micro-fibers
    ctx.fillStyle = light
      ? "rgba(15, 23, 42, 0.022)"
      : "rgba(255, 255, 255, 0.026)";
    for (let y = bbox.y; y < bbox.y + bbox.h; y += 3) {
      ctx.fillRect(bbox.x, y, bbox.w, 1);
    }

    if (item.motif === "Garis") {
      ctx.fillStyle = light ? shade(0.76) : shade(1.38);
      for (let x = bbox.x + 10; x < bbox.x + bbox.w; x += 22) {
        ctx.fillRect(x, bbox.y, 5, bbox.h);
      }
    } else if (item.motif === "Kotak-kotak") {
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = light ? shade(0.64) : shade(1.52);
      for (let x = bbox.x; x < bbox.x + bbox.w; x += 38) {
        ctx.fillRect(x, bbox.y, 10, bbox.h);
      }
      for (let y = bbox.y; y < bbox.y + bbox.h; y += 38) {
        ctx.fillRect(bbox.x, y, bbox.w, 10);
      }
      ctx.globalAlpha = 1;
    }
  }

  // 3D cylindrical studio shading + subtle trouser press crease
  if (isPants) {
    for (const legCx of [308, 460]) {
      const legGrad = ctx.createLinearGradient(legCx - 76, 0, legCx + 76, 0);
      legGrad.addColorStop(0, "rgba(15, 23, 42, 0.14)");
      legGrad.addColorStop(
        0.5,
        light ? "rgba(255, 255, 255, 0.22)" : "rgba(255, 255, 255, 0.1)"
      );
      legGrad.addColorStop(1, "rgba(15, 23, 42, 0.15)");
      ctx.fillStyle = legGrad;
      ctx.fillRect(legCx - 78, bbox.y, 156, bbox.h);
    }
  } else {
    const cylGrad = ctx.createLinearGradient(bbox.x, 0, bbox.x + bbox.w, 0);
    cylGrad.addColorStop(0, "rgba(15, 23, 42, 0.14)");
    cylGrad.addColorStop(
      0.44,
      light ? "rgba(255, 255, 255, 0.2)" : "rgba(255, 255, 255, 0.09)"
    );
    cylGrad.addColorStop(1, "rgba(15, 23, 42, 0.16)");
    ctx.fillStyle = cylGrad;
    ctx.fillRect(bbox.x, bbox.y, bbox.w, bbox.h);
  }
  ctx.restore();

  ctx.save();
  ctx.lineWidth = 2.0;
  ctx.strokeStyle = light ? "rgba(100, 116, 139, 0.38)" : shade(0.7);
  ctx.stroke(path);
  ctx.restore();
}

/**
 * Generates a high-resolution (768x1024) white-background full-outfit studio collage `File` (`Blob`):
 * - Upper Half (y = 42..508): Outer layered visibly open over Top
 * - Lower Half (y = 520..976): Pants / Trousers / Jeans / Shorts
 */
async function renderBrowserFullOutfitCollageBlob(
  look: CuratedLookVariation
): Promise<File> {
  const cw = 768;
  const ch = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Kanvas browser tidak tersedia untuk kolase pakaian.");
  }

  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, cw, ch);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const [topPhoto, outerPhoto, bottomPhoto] = await Promise.all([
    loadOptionalGarmentPhoto(look.atasan),
    loadOptionalGarmentPhoto(look.outer),
    loadOptionalGarmentPhoto(look.bawahan),
  ]);

  // 1. LOWER HALF (y = 520..976): Pants / Trousers / Jeans / Shorts
  if (look.bawahan) {
    const lowerBot = look.bawahan.nama.toLowerCase();
    const isShorts = lowerBot.includes("pendek") || lowerBot.includes("short");
    const isJeans = lowerBot.includes("jeans") || lowerBot.includes("denim");
    const hemY = isShorts ? 758 : 974;

    const pantsPath = new Path2D();
    pantsPath.moveTo(248, 520);
    pantsPath.quadraticCurveTo(384, 528, 520, 520);
    pantsPath.quadraticCurveTo(544, 650, 534, hemY);
    pantsPath.lineTo(422, hemY);
    pantsPath.quadraticCurveTo(404, 718, 384, 636);
    pantsPath.quadraticCurveTo(364, 718, 346, hemY);
    pantsPath.lineTo(234, hemY);
    pantsPath.quadraticCurveTo(224, 650, 248, 520);
    pantsPath.closePath();

    paintStudioCollageShape(
      ctx,
      pantsPath,
      look.bawahan,
      bottomPhoto,
      { x: 222, y: 518, w: 324, h: hemY - 518 },
      true,
      18
    );

    // Waistband, fly, pockets & topstitching
    const lightBot = isLightHex(look.bawahan.warnaHex);
    ctx.save();
    ctx.strokeStyle = isJeans
      ? "rgba(217, 149, 42, 0.78)"
      : lightBot
        ? "rgba(71, 85, 105, 0.42)"
        : "rgba(248, 250, 252, 0.26)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(249, 546);
    ctx.lineTo(519, 546);
    ctx.moveTo(384, 524);
    ctx.lineTo(384, 626);
    ctx.moveTo(250, 562);
    ctx.lineTo(294, 616);
    ctx.moveTo(518, 562);
    ctx.lineTo(474, 616);
    ctx.stroke();

    ctx.fillStyle = lightBot ? "#64748B" : "#CBD5E1";
    ctx.beginPath();
    ctx.arc(384, 534, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 2. UPPER HALF (y = 54..506): Inner Top + Optional Open Layered Outer
  if (look.atasan) {
    const lowerTop = look.atasan.nama.toLowerCase();
    const isTee =
      lowerTop.includes("kaos") ||
      lowerTop.includes("t-shirt") ||
      lowerTop.includes("tee") ||
      lowerTop.includes("oversized");
    const isPolo = lowerTop.includes("polo");

    const topPath = new Path2D();
    if (look.outer) {
      topPath.moveTo(304, 64);
      topPath.quadraticCurveTo(384, isTee ? 114 : 104, 464, 64);
      topPath.lineTo(524, 102);
      topPath.lineTo(526, 502);
      topPath.quadraticCurveTo(384, 508, 242, 502);
      topPath.lineTo(244, 102);
      topPath.closePath();
    } else {
      topPath.moveTo(308, 66);
      topPath.quadraticCurveTo(384, isTee ? 116 : 104, 460, 66);
      topPath.lineTo(560, 106);
      if (isTee || isPolo) {
        topPath.lineTo(658, 242);
        topPath.lineTo(590, 286);
      } else {
        topPath.lineTo(656, 472);
        topPath.lineTo(596, 486);
      }
      topPath.lineTo(526, 214);
      topPath.lineTo(532, 504);
      topPath.quadraticCurveTo(384, 510, 236, 504);
      topPath.lineTo(242, 214);
      if (isTee || isPolo) {
        topPath.lineTo(178, 286);
        topPath.lineTo(110, 242);
      } else {
        topPath.lineTo(172, 486);
        topPath.lineTo(112, 472);
      }
      topPath.lineTo(208, 106);
      topPath.closePath();
    }

    paintStudioCollageShape(
      ctx,
      topPath,
      look.atasan,
      topPhoto,
      { x: 108, y: 60, w: 552, h: 452 },
      false,
      20
    );

    // Shirt collar wings + placket buttons OR crewneck ribbed trim
    const lightTop = isLightHex(look.atasan.warnaHex);
    const topRgb = parseHexToRgb(look.atasan.warnaHex, "#FFFFFF");
    ctx.save();
    if (!isTee) {
      ctx.fillStyle = `rgb(${clampByte(topRgb.r * 0.97 + 4)}, ${clampByte(
        topRgb.g * 0.97 + 4
      )}, ${clampByte(topRgb.b * 0.97 + 4)})`;
      ctx.strokeStyle = lightTop
        ? "rgba(100, 116, 139, 0.5)"
        : "rgba(255, 255, 255, 0.34)";
      ctx.lineWidth = 2;

      const leftCollar = new Path2D();
      leftCollar.moveTo(310, 60);
      leftCollar.lineTo(382, 98);
      leftCollar.lineTo(348, 132);
      leftCollar.lineTo(296, 88);
      leftCollar.closePath();
      ctx.fill(leftCollar);
      ctx.stroke(leftCollar);

      const rightCollar = new Path2D();
      rightCollar.moveTo(458, 60);
      rightCollar.lineTo(472, 88);
      rightCollar.lineTo(420, 132);
      rightCollar.lineTo(386, 98);
      rightCollar.closePath();
      ctx.fill(rightCollar);
      ctx.stroke(rightCollar);

      const placketEndY = isPolo ? 210 : 498;
      ctx.strokeStyle = lightTop
        ? "rgba(148, 163, 184, 0.42)"
        : "rgba(255, 255, 255, 0.2)";
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.moveTo(384, 102);
      ctx.lineTo(384, placketEndY);
      ctx.stroke();

      const btnYs = isPolo ? [136, 178] : [144, 210, 276, 342, 408, 470];
      for (const by of btnYs) {
        ctx.beginPath();
        ctx.arc(384, by, 3.8, 0, Math.PI * 2);
        ctx.fillStyle = lightTop ? "#94A3B8" : "#E2E8F0";
        ctx.fill();
      }
    } else {
      ctx.strokeStyle = lightTop
        ? "rgba(100, 116, 139, 0.38)"
        : "rgba(255, 255, 255, 0.24)";
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(312, 70);
      ctx.quadraticCurveTo(384, 118, 456, 70);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 3. OUTER LAYERED VISIBLY OPEN OVER TOP ON UPPER HALF
  if (look.outer) {
    const lowerOuter = look.outer.nama.toLowerCase();
    const isBlazer = lowerOuter.includes("blazer") || lowerOuter.includes("jas");
    const isBomber = lowerOuter.includes("bomber");
    const isHoodie = lowerOuter.includes("hoodie") || lowerOuter.includes("fleece");
    const outRgb = parseHexToRgb(look.outer.warnaHex, "#334155");
    const shadeOut = (k: number) =>
      `rgb(${clampByte(outRgb.r * k)}, ${clampByte(
        outRgb.g * k
      )}, ${clampByte(outRgb.b * k)})`;

    if (isHoodie) {
      const hoodPath = new Path2D();
      hoodPath.moveTo(272, 92);
      hoodPath.quadraticCurveTo(292, 36, 384, 34);
      hoodPath.quadraticCurveTo(476, 36, 496, 92);
      hoodPath.lineTo(454, 84);
      hoodPath.quadraticCurveTo(384, 60, 314, 84);
      hoodPath.closePath();
      ctx.save();
      ctx.fillStyle = shadeOut(0.88);
      ctx.strokeStyle = shadeOut(0.65);
      ctx.lineWidth = 2.2;
      ctx.fill(hoodPath);
      ctx.stroke(hoodPath);
      ctx.restore();
    }

    // Cast shadow from open jacket edges onto inner Top
    ctx.save();
    ctx.fillStyle = "rgba(15, 23, 42, 0.16)";
    ctx.filter = "blur(5px)";
    ctx.fillRect(322, 96, 14, 404);
    ctx.fillRect(432, 96, 14, 404);
    ctx.restore();

    const leftOuter = new Path2D();
    leftOuter.moveTo(300, 62);
    leftOuter.lineTo(328, 96);
    leftOuter.lineTo(332, isBlazer ? 488 : 506);
    if (isBlazer) {
      leftOuter.quadraticCurveTo(292, 512, 224, 506);
    } else {
      leftOuter.lineTo(224, 506);
    }
    leftOuter.lineTo(234, 218);
    leftOuter.lineTo(162, 488);
    leftOuter.lineTo(104, 472);
    leftOuter.lineTo(198, 102);
    leftOuter.closePath();

    const rightOuter = new Path2D();
    rightOuter.moveTo(468, 62);
    rightOuter.lineTo(570, 102);
    rightOuter.lineTo(664, 472);
    rightOuter.lineTo(606, 488);
    rightOuter.lineTo(534, 218);
    rightOuter.lineTo(544, 506);
    if (isBlazer) {
      rightOuter.quadraticCurveTo(476, 512, 436, 488);
    } else {
      rightOuter.lineTo(436, 506);
    }
    rightOuter.lineTo(440, 96);
    rightOuter.closePath();

    paintStudioCollageShape(
      ctx,
      leftOuter,
      look.outer,
      outerPhoto,
      { x: 102, y: 60, w: 234, h: 454 },
      false,
      22
    );
    paintStudioCollageShape(
      ctx,
      rightOuter,
      look.outer,
      outerPhoto,
      { x: 432, y: 60, w: 234, h: 454 },
      false,
      22
    );

    // Outerwear tailoring details
    ctx.save();
    if (isBlazer) {
      ctx.fillStyle = shadeOut(1.12);
      ctx.strokeStyle = shadeOut(0.64);
      ctx.lineWidth = 2;

      const leftLapel = new Path2D();
      leftLapel.moveTo(298, 64);
      leftLapel.lineTo(328, 96);
      leftLapel.lineTo(331, 316);
      leftLapel.lineTo(284, 192);
      leftLapel.lineTo(300, 170);
      leftLapel.lineTo(282, 152);
      leftLapel.closePath();
      ctx.fill(leftLapel);
      ctx.stroke(leftLapel);

      const rightLapel = new Path2D();
      rightLapel.moveTo(470, 64);
      rightLapel.lineTo(486, 152);
      rightLapel.lineTo(468, 170);
      rightLapel.lineTo(484, 192);
      rightLapel.lineTo(437, 316);
      rightLapel.lineTo(440, 96);
      rightLapel.closePath();
      ctx.fill(rightLapel);
      ctx.stroke(rightLapel);
    } else if (isBomber) {
      ctx.strokeStyle = shadeOut(0.74);
      ctx.lineWidth = 10;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(298, 66);
      ctx.lineTo(326, 98);
      ctx.moveTo(470, 66);
      ctx.lineTo(442, 98);
      ctx.stroke();

      ctx.strokeStyle = "#CBD5E1";
      ctx.lineWidth = 3;
      ctx.setLineDash([5, 3]);
      ctx.beginPath();
      ctx.moveTo(329, 98);
      ctx.lineTo(332, 504);
      ctx.moveTo(439, 98);
      ctx.lineTo(436, 504);
      ctx.stroke();
    } else if (isHoodie) {
      ctx.strokeStyle = "#E2E8F0";
      ctx.lineWidth = 3.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(318, 96);
      ctx.lineTo(314, 212);
      ctx.moveTo(450, 96);
      ctx.lineTo(454, 212);
      ctx.stroke();
    }
    ctx.restore();
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error("Gagal mengekspor Blob kolase pakaian 768x1024"));
      },
      "image/png",
      1
    );
  });

  return new File([blob], "outfit-collage-768x1024.png", { type: "image/png" });
}

// ---------------------------------------------------------------------------
// Direct Browser Gradio Space Helpers (3-Minute Timeout: Kolors -> OOTDiffusion)
// ---------------------------------------------------------------------------

interface GradioParamMeta {
  parameter_name?: string | null;
  label?: string;
  component?: string;
  parameter_default?: unknown;
}

interface GradioEndpointMeta {
  parameters?: GradioParamMeta[];
}

interface GradioApiView {
  named_endpoints?: Record<string, GradioEndpointMeta>;
  unnamed_endpoints?: Record<string, GradioEndpointMeta>;
}

function extractGradioImageUrl(
  data: unknown,
  rootUrl?: string,
  apiPrefix = "",
  depth = 0
): string | null {
  if (depth > 7 || data == null) return null;
  if (typeof data === "string") {
    if (/^(https?:\/\/|data:image\/)/i.test(data)) return data;
    if (data.startsWith("/") && rootUrl) {
      return `${rootUrl.replace(/\/$/, "")}${data}`;
    }
    return null;
  }
  if (Array.isArray(data)) {
    for (const entry of data) {
      const found = extractGradioImageUrl(entry, rootUrl, apiPrefix, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (typeof data === "object") {
    const rec = data as Record<string, unknown>;
    if (typeof rec.url === "string" && rec.url) {
      if (/^(https?:\/\/|data:image\/)/i.test(rec.url)) return rec.url;
      if (rec.url.startsWith("/") && rootUrl) {
        return `${rootUrl.replace(/\/$/, "")}${rec.url}`;
      }
    }
    if (typeof rec.path === "string" && rec.path && rootUrl) {
      if (/^https?:\/\//i.test(rec.path)) return rec.path;
      const prefix = apiPrefix ? `/${apiPrefix.replace(/^\/|\/$/g, "")}` : "";
      return `${rootUrl.replace(/\/$/, "")}${prefix}/file=${rec.path}`;
    }
    for (const key of ["image", "value", "composite", "background", "data"]) {
      const found = extractGradioImageUrl(
        rec[key],
        rootUrl,
        apiPrefix,
        depth + 1
      );
      if (found) return found;
    }
  }
  return null;
}

function extractGradioFailureText(rawData: unknown): string {
  if (Array.isArray(rawData)) {
    for (let i = rawData.length - 1; i >= 0; i -= 1) {
      const item = rawData[i];
      if (typeof item === "string" && item.trim().length > 0) {
        return item.trim().slice(0, 72);
      }
    }
  }
  return "respons kosong tanpa gambar";
}

async function fetchRemoteImageAsDataUrl(
  url: string,
  hfToken?: string
): Promise<string> {
  if (url.startsWith("data:image/")) return url;

  // Try signed/public GET first without custom headers to avoid browser CORS preflight rejections
  try {
    const plainRes = await withBrowserTimeout(
      fetch(url),
      20_000,
      "Unduhan gambar VTON"
    );
    if (plainRes.ok) {
      const blob = await plainRes.blob();
      return await blobToDataUrl(blob);
    }
    if ((plainRes.status === 401 || plainRes.status === 403) && hfToken) {
      const authRes = await withBrowserTimeout(
        fetch(url, { headers: { Authorization: `Bearer ${hfToken}` } }),
        20_000,
        "Unduhan terautentikasi gambar VTON"
      );
      if (authRes.ok) {
        const blob = await authRes.blob();
        return await blobToDataUrl(blob);
      }
    }
  } catch {
    // Fallback to raw URL if fetch fails
  }
  return url;
}

async function runKolorsBrowserVton(params: {
  personFile: File;
  garmentFile: File;
  hfToken: string;
}): Promise<string> {
  const { personFile, garmentFile, hfToken } = params;
  const trimmed = hfToken.trim();
  const typedToken = trimmed ? (trimmed as `hf_${string}`) : undefined;

  let app: Client | null = null;
  try {
    app = await Client.connect(
      HF_KOLORS_SPACE,
      typedToken
        ? { hf_token: typedToken, token: typedToken, record_history: false }
        : { record_history: false }
    );

    const api = (await app
      .view_api()
      .catch(() => ({ named_endpoints: {}, unnamed_endpoints: {} }))) as GradioApiView;
    const named = api.named_endpoints ?? {};
    const loMeta =
      named["/lo"] ??
      named["lo"] ??
      Object.values(named).find((m) => (m.parameters?.length ?? 0) >= 2);

    const orderedArgs = (() => {
      const pList = loMeta?.parameters;
      if (!pList || pList.length < 2) {
        return [personFile, garmentFile, 0, true];
      }
      let assignedPerson = false;
      return pList.map((p) => {
        const key = `${p.parameter_name || ""} ${p.label || ""}`.toLowerCase();
        const comp = (p.component || "").toLowerCase();
        if (
          key.includes("garment") ||
          key.includes("cloth") ||
          key.includes("garm")
        ) {
          return garmentFile;
        }
        if (key.includes("person") || key.includes("human")) {
          assignedPerson = true;
          return personFile;
        }
        if (comp.includes("image")) {
          if (!assignedPerson) {
            assignedPerson = true;
            return personFile;
          }
          return garmentFile;
        }
        if (key.includes("random") || comp.includes("checkbox")) return true;
        if (key.includes("seed") || comp.includes("slider")) return 0;
        return p.parameter_default ?? 0;
      });
    })();

    let rawData: unknown;
    try {
      const res = await app.predict("/lo", orderedArgs);
      rawData = res.data;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      // When Kwai-Kolors hides named endpoints (`api_name: false`), invoke the 4-input tryon dependency id directly
      if (/no endpoint matching/i.test(msg)) {
        const deps = (
          app.config as
            | {
                dependencies?: {
                  id: number;
                  inputs?: unknown[];
                  outputs?: unknown[];
                }[];
              }
            | undefined
        )?.dependencies;
        const tryonDep = deps?.find(
          (d) =>
            Array.isArray(d.inputs) &&
            d.inputs.length === 4 &&
            Array.isArray(d.outputs) &&
            d.outputs.length >= 1
        );
        if (tryonDep && typeof tryonDep.id === "number") {
          const depRes = await app.predict(tryonDep.id, orderedArgs);
          rawData = depRes.data;
        } else {
          throw err;
        }
      } else {
        throw err;
      }
    }

    const imgUrl = extractGradioImageUrl(
      rawData,
      app.config?.root,
      app.api_prefix
    );
    if (!imgUrl) {
      throw new Error(extractGradioFailureText(rawData));
    }
    return await fetchRemoteImageAsDataUrl(imgUrl, trimmed);
  } finally {
    try {
      app?.close();
    } catch {
      // ignore close errors
    }
  }
}

async function runOotDiffusionBrowserVton(params: {
  personFile: File;
  garmentFile: File;
  look: CuratedLookVariation;
  hfToken: string;
}): Promise<{ imageDataUrl: string; endpointUsed: string }> {
  const { personFile, garmentFile, look, hfToken } = params;
  const trimmed = hfToken.trim();
  const typedToken = trimmed ? (trimmed as `hf_${string}`) : undefined;

  let app: Client | null = null;
  try {
    app = await Client.connect(
      HF_OOTD_SPACE,
      typedToken
        ? { hf_token: typedToken, token: typedToken, record_history: false }
        : { record_history: false }
    );

    const api = (await app
      .view_api()
      .catch(() => ({ named_endpoints: {} }))) as GradioApiView;
    const named = api.named_endpoints ?? {};
    const hasProcessDc = Boolean(named["/process_dc"] || named["process_dc"]);
    const hasProcessHd = Boolean(named["/process_hd"] || named["process_hd"]);

    // DressCode `/process_dc` with category `"Dress"` replaces full-body upper + lower outfit together (`n_steps: 30`)
    const dcCategory =
      (look.atasan || look.outer) && look.bawahan
        ? "Dress"
        : look.bawahan && !look.atasan && !look.outer
          ? "Lower-body"
          : "Upper-body";

    let rawData: unknown = null;
    let endpointUsed = "/process_dc";

    if (hasProcessDc) {
      try {
        const dcRes = await app.predict("/process_dc", [
          personFile,
          garmentFile,
          dcCategory,
          1,
          30,
          2.0,
          42,
        ]);
        rawData = dcRes.data;
        endpointUsed = "/process_dc";
      } catch (dcErr: unknown) {
        if (!hasProcessHd) throw dcErr;
      }
    }

    if (!rawData) {
      const hdRes = await app.predict("/process_hd", [
        personFile,
        garmentFile,
        1,
        30,
        2.0,
        42,
      ]);
      rawData = hdRes.data;
      endpointUsed = "/process_hd";
    }

    const imgUrl = extractGradioImageUrl(
      rawData,
      app.config?.root,
      app.api_prefix
    );
    if (!imgUrl) {
      throw new Error(extractGradioFailureText(rawData));
    }
    const imageDataUrl = await fetchRemoteImageAsDataUrl(imgUrl, trimmed);
    return { imageDataUrl, endpointUsed };
  } finally {
    try {
      app?.close();
    } catch {
      // ignore close errors
    }
  }
}

// ---------------------------------------------------------------------------
// MediaPipe Pose Skeleton & High-Res Footwear + Eyewear Realism Compositing
// ---------------------------------------------------------------------------

function buildFallbackProportionalLandmarks(): RawPoseLandmark[] {
  const pts: RawPoseLandmark[] = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    visibility: 0.9,
  }));
  pts[0] = { x: 0.5, y: 0.145, visibility: 0.95 };
  pts[2] = { x: 0.472, y: 0.132, visibility: 0.95 };
  pts[5] = { x: 0.528, y: 0.132, visibility: 0.95 };
  pts[7] = { x: 0.448, y: 0.14, visibility: 0.9 };
  pts[8] = { x: 0.552, y: 0.14, visibility: 0.9 };
  pts[11] = { x: 0.39, y: 0.245, visibility: 0.98 };
  pts[12] = { x: 0.61, y: 0.245, visibility: 0.98 };
  pts[13] = { x: 0.345, y: 0.39, visibility: 0.95 };
  pts[14] = { x: 0.655, y: 0.39, visibility: 0.95 };
  pts[15] = { x: 0.33, y: 0.52, visibility: 0.92 };
  pts[16] = { x: 0.67, y: 0.52, visibility: 0.92 };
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
  const exposure = Math.min(
    1.12,
    Math.max(0.8, 0.88 + ((lum - 120) / 255) * 0.28)
  );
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

  const baseShoeLen = Math.min(
    refShoulderSpan * 0.54,
    Math.max(refShoulderSpan * 0.38, shinLen * 0.44)
  );
  const rawFootVecX = toe.x - heel.x;
  const rawFootVecY = toe.y - heel.y;
  const rawFootHoriz = Math.abs(rawFootVecX);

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

  const centerX =
    ankle.x * 0.52 + ((heel.x + toe.x) * 0.5) * 0.48 + dirSign * shoeW * 0.08;
  const centerY = Math.max(
    ankle.y + shoeH * 0.42,
    ankle.y * 0.38 + Math.max(heel.y, toe.y) * 0.62
  );
  const tiltRad = Math.max(
    -0.22,
    Math.min(
      0.22,
      Math.atan2(
        rawFootVecY,
        Math.max(shoeW * 0.6, Math.abs(rawFootVecX))
      ) *
        0.28 *
        dirSign
    )
  );

  ctx.save();
  ctx.translate(centerX, centerY);
  ctx.rotate(tiltRad);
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

  // 2. Crisp outsole-to-floor contact shadow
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
    const solePath = new Path2D();
    solePath.moveTo(-hw * 0.92, hh * 0.28);
    solePath.bezierCurveTo(
      -hw * 0.96,
      hh * 0.72,
      hw * 0.98,
      hh * 0.74,
      hw * 0.98,
      hh * 0.34
    );
    solePath.bezierCurveTo(
      hw * 0.96,
      hh * 0.08,
      -hw * 0.88,
      hh * 0.06,
      -hw * 0.92,
      hh * 0.28
    );
    solePath.closePath();
    ctx.fillStyle = shadeCol(0.78);
    ctx.fill(solePath);

    const strapPath = new Path2D();
    strapPath.moveTo(-hw * 0.32, hh * 0.34);
    strapPath.bezierCurveTo(
      -hw * 0.28,
      -hh * 0.56,
      hw * 0.44,
      -hh * 0.54,
      hw * 0.52,
      hh * 0.36
    );
    strapPath.bezierCurveTo(
      hw * 0.22,
      hh * 0.48,
      -hw * 0.1,
      hh * 0.46,
      -hw * 0.32,
      hh * 0.34
    );
    strapPath.closePath();

    const strapGrad = ctx.createLinearGradient(
      -hw * 0.3,
      -hh * 0.55,
      hw * 0.5,
      hh * 0.4
    );
    strapGrad.addColorStop(0, shadeCol(1.12));
    strapGrad.addColorStop(0.55, shadeCol(0.98));
    strapGrad.addColorStop(1, shadeCol(0.74));
    ctx.fillStyle = strapGrad;
    ctx.fill(strapPath);
  } else if (isClog) {
    const clogPath = new Path2D();
    clogPath.moveTo(-hw * 0.92, -hh * 0.18);
    clogPath.bezierCurveTo(
      -hw * 0.62,
      -hh * 0.78,
      hw * 0.22,
      -hh * 0.68,
      hw * 0.92,
      hh * 0.04
    );
    clogPath.bezierCurveTo(
      hw * 1.04,
      hh * 0.48,
      hw * 0.82,
      hh * 0.72,
      hw * 0.18,
      hh * 0.72
    );
    clogPath.bezierCurveTo(
      -hw * 0.54,
      hh * 0.72,
      -hw * 0.96,
      hh * 0.56,
      -hw * 0.92,
      -hh * 0.18
    );
    clogPath.closePath();

    const clogGrad = ctx.createLinearGradient(0, -hh * 0.75, 0, hh * 0.72);
    clogGrad.addColorStop(0, shadeCol(1.1));
    clogGrad.addColorStop(0.6, shadeCol(0.96));
    clogGrad.addColorStop(1, shadeCol(0.72));
    ctx.fillStyle = clogGrad;
    ctx.fill(clogPath);

    ctx.fillStyle = lightUpper
      ? "rgba(30, 41, 59, 0.26)"
      : "rgba(15, 23, 42, 0.45)";
    for (const [vx, vy] of [
      [0.18, -0.06],
      [0.42, 0.04],
      [0.62, 0.15],
    ]) {
      ctx.beginPath();
      ctx.ellipse(
        hw * vx,
        hh * vy,
        hw * 0.075,
        hh * 0.09,
        0.2,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  } else {
    const upperPath = new Path2D();
    upperPath.moveTo(-hw * 0.88, -hh * 0.62);
    upperPath.bezierCurveTo(
      -hw * 0.52,
      -hh * 0.38,
      -hw * 0.22,
      -hh * 0.82,
      hw * 0.04,
      -hh * 0.72
    );
    upperPath.bezierCurveTo(
      hw * 0.36,
      -hh * 0.36,
      hw * 0.78,
      -hh * 0.18,
      hw * 0.96,
      hh * 0.16
    );
    upperPath.bezierCurveTo(
      hw * 1.02,
      hh * 0.42,
      hw * 0.78,
      hh * 0.52,
      hw * 0.12,
      hh * 0.52
    );
    upperPath.bezierCurveTo(
      -hw * 0.48,
      hh * 0.52,
      -hw * 0.94,
      hh * 0.48,
      -hw * 0.94,
      hh * 0.18
    );
    upperPath.bezierCurveTo(
      -hw * 0.96,
      -hh * 0.18,
      -hw * 0.94,
      -hh * 0.44,
      -hw * 0.88,
      -hh * 0.62
    );
    upperPath.closePath();

    const upperGrad = ctx.createLinearGradient(
      -hw * 0.9,
      -hh * 0.75,
      hw * 0.95,
      hh * 0.55
    );
    upperGrad.addColorStop(0, shadeCol(0.84));
    upperGrad.addColorStop(0.38, shadeCol(1.12));
    upperGrad.addColorStop(0.72, shadeCol(1.0));
    upperGrad.addColorStop(1, shadeCol(0.76));
    ctx.fillStyle = upperGrad;
    ctx.fill(upperPath);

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

    if (!isFormal) {
      ctx.strokeStyle = lightUpper
        ? "rgba(71, 85, 105, 0.28)"
        : "rgba(255, 255, 255, 0.2)";
      ctx.lineWidth = Math.max(1.4, shoeH * 0.045);
      ctx.beginPath();
      ctx.moveTo(hw * 0.48, hh * 0.48);
      ctx.quadraticCurveTo(hw * 0.54, -hh * 0.06, hw * 0.88, hh * 0.06);
      ctx.stroke();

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
      ctx.strokeStyle = shadeCol(0.64, 0.85);
      ctx.lineWidth = Math.max(2.2, shoeH * 0.1);
      ctx.beginPath();
      ctx.moveTo(hw * 0.06, -hh * 0.46);
      ctx.quadraticCurveTo(hw * 0.18, -hh * 0.05, hw * 0.04, hh * 0.38);
      ctx.stroke();
    }
    ctx.restore();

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

    ctx.strokeStyle = "rgba(15, 23, 42, 0.24)";
    ctx.lineWidth = Math.max(1.2, shoeH * 0.038);
    ctx.beginPath();
    ctx.moveTo(-hw * 0.93, hh * 0.26);
    ctx.bezierCurveTo(
      -hw * 0.48,
      hh * 0.48,
      hw * 0.42,
      hh * 0.48,
      hw * 0.96,
      hh * 0.22
    );
    ctx.stroke();
  }

  // 3. Soft trouser-hem-over-ankle occlusion shadow
  ctx.save();
  ctx.filter = `blur(${Math.max(3, Math.round(shoeH * 0.14))}px)`;
  ctx.fillStyle = "rgba(15, 23, 42, 0.28)";
  ctx.beginPath();
  ctx.ellipse(-hw * 0.24, -hh * 0.56, hw * 0.54, hh * 0.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.restore();
}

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

  // 1. EYEWEAR (Sunglasses / Optical Glasses)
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
    if (
      leftEar &&
      Math.hypot(leftEar.x - leftHingeWorld.x, leftEar.y - leftHingeWorld.y) <
        eyeSpan * 1.6
    ) {
      ctx.beginPath();
      ctx.moveTo(leftHingeWorld.x, leftHingeWorld.y);
      ctx.lineTo(
        leftHingeWorld.x * 0.25 + leftEar.x * 0.75,
        leftHingeWorld.y * 0.35 + leftEar.y * 0.65
      );
      ctx.stroke();
    }
    if (
      rightEar &&
      Math.hypot(
        rightEar.x - rightHingeWorld.x,
        rightEar.y - rightHingeWorld.y
      ) <
        eyeSpan * 1.6
    ) {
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

    const rimThickness = Math.max(2.4, eyeSpan * 0.105);
    for (const sign of [-1, 1]) {
      const lx = sign === -1 ? -bridgeHalf - lensW : bridgeHalf;
      const ly = -lensH * 0.46;

      const lensPath = new Path2D();
      const rTop = lensH * 0.24;
      const rBot = lensH * 0.42;
      lensPath.roundRect(lx, ly, lensW, lensH, [rTop, rTop, rBot, rBot]);

      if (isSunglasses) {
        const lensGrad = ctx.createLinearGradient(
          lx,
          ly,
          lx + lensW * 0.6,
          ly + lensH
        );
        lensGrad.addColorStop(0, "rgba(12, 18, 30, 0.84)");
        lensGrad.addColorStop(0.6, "rgba(22, 32, 48, 0.76)");
        lensGrad.addColorStop(1, "rgba(38, 50, 68, 0.64)");
        ctx.fillStyle = lensGrad;
      } else {
        const clearGrad = ctx.createLinearGradient(
          lx,
          ly,
          lx + lensW,
          ly + lensH
        );
        clearGrad.addColorStop(0, "rgba(226, 242, 254, 0.18)");
        clearGrad.addColorStop(1, "rgba(255, 255, 255, 0.05)");
        ctx.fillStyle = clearGrad;
      }
      ctx.fill(lensPath);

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

      ctx.strokeStyle = frameCol(1.0);
      ctx.lineWidth = rimThickness;
      ctx.stroke(lensPath);

      ctx.strokeStyle = "rgba(255, 255, 255, 0.26)";
      ctx.lineWidth = Math.max(1, rimThickness * 0.32);
      ctx.beginPath();
      ctx.moveTo(lx + lensW * 0.16, ly - rimThickness * 0.1);
      ctx.lineTo(lx + lensW * 0.84, ly - rimThickness * 0.1);
      ctx.stroke();
    }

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

  // 2. WRISTWATCH (`jam tangan`)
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

    ctx.save();
    ctx.filter = "blur(2.5px)";
    ctx.fillStyle = "rgba(15, 23, 42, 0.28)";
    ctx.beginPath();
    ctx.ellipse(1, 2, bandRadius * 0.85, bandRadius * 1.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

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

  // 3. BASEBALL CAP (`topi`)
  if (
    lower.includes("topi") ||
    lower.includes("baseball") ||
    lower.includes("cap")
  ) {
    const eA = pts[2];
    const eB = pts[5];
    if (!eA || !eB) return;
    const leftEye = eA.x <= eB.x ? eA : eB;
    const rightEye = eA.x <= eB.x ? eB : eA;
    const eyeSpan = Math.hypot(
      rightEye.x - leftEye.x,
      rightEye.y - leftEye.y
    );
    const midX = (leftEye.x + rightEye.x) * 0.5;
    const midY = (leftEye.y + rightEye.y) * 0.5;
    if (midY < eyeSpan * 1.4) return;

    const rollRad = Math.max(
      -0.4,
      Math.min(
        0.4,
        Math.atan2(rightEye.y - leftEye.y, rightEye.x - leftEye.x)
      )
    );
    const crownW = eyeSpan * 2.65;
    const crownH = eyeSpan * 1.55;

    ctx.save();
    ctx.translate(midX, midY - eyeSpan * 0.62);
    ctx.rotate(rollRad);

    ctx.save();
    ctx.filter = "blur(4px)";
    ctx.fillStyle = "rgba(15, 23, 42, 0.28)";
    ctx.beginPath();
    ctx.ellipse(
      0,
      crownH * 0.16,
      crownW * 0.52,
      crownH * 0.18,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();
    ctx.restore();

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
      if (!fc.ankle || fc.ankle.y < sh * 0.54 || fc.ankle.y > sh * 0.985) {
        continue;
      }
      const shinLen = fc.knee
        ? Math.max(
            sh * 0.09,
            Math.hypot(fc.ankle.x - fc.knee.x, fc.ankle.y - fc.knee.y)
          )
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

  ctx.drawImage(overCanvas, 0, 0, sw, sh, 0, 0, vw, vh);
  return canvas.toDataURL("image/jpeg", 0.95);
}

/**
 * Selects the top 2 high-impact, head-to-toe curated Looks from the user's wardrobe.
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
      <div
        className="pointer-events-none absolute inset-0 opacity-35"
        style={{
          backgroundImage: "radial-gradient(#CBD5E1 1px, transparent 1px)",
          backgroundSize: "16px 16px",
        }}
      />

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

      <div className="relative z-10 flex-1 flex flex-col items-center justify-center gap-1.5 my-1">
        <div className="flex items-center justify-center gap-2 w-full">
          {look.atasan && (
            <div className="flex flex-col items-center bg-white/90 rounded-2xl border border-[#E2E8F0] px-3 py-2 shadow-2xs">
              <div
                className={
                  look.outer
                    ? "w-24 h-24 sm:w-26 sm:h-26"
                    : "w-30 h-28 sm:w-32 sm:h-30"
                }
              >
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

interface BrowserQueueTask {
  look: CuratedLookVariation;
  session: FullBodyPhotoSession;
  cacheKey: string;
  forceRetry: boolean;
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
  // Keep unused legacy callbacks referenced cleanly for strict Studio3DTab prop compatibility
  void onRenderGeminiLook;
  void onGenerateAllLooks;
  void autoRenderOnUpload;
  void onAutoRenderOnUploadChange;
  void onOpenLightbox;

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [analyzingStatus, setAnalyzingStatus] = useState<string>("");
  const [showLandmarks, setShowLandmarks] = useState<boolean>(false);
  const [poseSkeleton, setPoseSkeleton] = useState<{
    src: string;
    url: string;
  } | null>(null);

  // Client-side 3-minute VTON queue state & cache (unrestricted by Vercel 60s limit)
  const [browserCache, setBrowserCache] = useState<
    Record<string, GeminiTryOnAuditResult>
  >({});
  const [browserLoadingMap, setBrowserLoadingMap] = useState<
    Record<string, boolean>
  >({});
  const [browserQueuePosMap, setBrowserQueuePosMap] = useState<
    Record<string, number>
  >({});
  const [browserErrorMap, setBrowserErrorMap] = useState<
    Record<string, string>
  >({});
  const [liveStatusMap, setLiveStatusMap] = useState<Record<string, string>>(
    {}
  );
  const [activeRenderStartedAt, setActiveRenderStartedAt] = useState<
    number | null
  >(null);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [localAutoRender, setLocalAutoRender] = useState<boolean>(false);

  // Per-card tab override tied to rendered image signature so newly rendered AI photos
  // automatically switch from "👕 Desain Outfit 2D" -> "✨ Foto Realistis AI"
  const [tabOverrides, setTabOverrides] = useState<
    Record<string, { renderedSig: string; mode: "ai" | "2d" }>
  >({});

  // Internal Before/After Lightbox Modal state
  const [internalLightbox, setInternalLightbox] = useState<{
    look: CuratedLookVariation;
    cacheKey: string;
  } | null>(null);
  const [lightboxMode, setLightboxMode] = useState<"side-by-side" | "slider">(
    "side-by-side"
  );
  const [lightboxSliderPct, setLightboxSliderPct] = useState<number>(50);

  // Refs for sequential `concurrency: 1` browser VTON worker
  const browserQueueRef = useRef<BrowserQueueTask[]>([]);
  const inFlightKeysRef = useRef<Set<string>>(new Set());
  const isWorkerRunningRef = useRef<boolean>(false);
  const lastJobFinishedAtRef = useRef<number>(0);
  const activePhotoKeyRef = useRef<string | null>(
    photoSession?.preprocessed.photoKey ?? null
  );
  const browserCacheRef = useRef<Record<string, GeminiTryOnAuditResult>>({});
  const sizingRef = useRef({ tbCm, bbKg, recommendedSize });
  const localAutoRenderRef = useRef<boolean>(localAutoRender);

  useEffect(() => {
    browserCacheRef.current = browserCache;
  }, [browserCache]);

  useEffect(() => {
    sizingRef.current = { tbCm, bbKg, recommendedSize };
  }, [tbCm, bbKg, recommendedSize]);

  useEffect(() => {
    localAutoRenderRef.current = localAutoRender;
  }, [localAutoRender]);

  useEffect(() => {
    activePhotoKeyRef.current = photoSession?.preprocessed.photoKey ?? null;
  }, [photoSession]);

  // Live elapsed-seconds ticker while browser VTON is actively rendering
  useEffect(() => {
    if (!activeRenderStartedAt) return;
    const interval = window.setInterval(() => {
      setElapsedSec(
        Math.max(0, Math.floor((Date.now() - activeRenderStartedAt) / 1000))
      );
    }, 1000);
    return () => window.clearInterval(interval);
  }, [activeRenderStartedAt]);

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
  const displayedLooksRef = useRef<CuratedLookVariation[]>(displayedLooks);
  useEffect(() => {
    displayedLooksRef.current = displayedLooks;
  }, [displayedLooks]);

  const hasRealPhoto = Boolean(
    photoSession &&
      !photoSession.isDemoSilhouette &&
      photoSession.preprocessed?.imageBase64
  );

  const syncBrowserQueuePositions = useCallback(() => {
    const nextPos: Record<string, number> = {};
    browserQueueRef.current.forEach((task, idx) => {
      nextPos[task.cacheKey] = idx + 1;
    });
    setBrowserQueuePosMap(nextPos);
  }, []);

  /**
   * Executes a single Look directly from the browser:
   * 1. Fast (< 5s) `/api/gemini-tryon` styling audit + HF token bridge
   * 2. High-res `768x1024` white-background full-outfit studio collage `Blob`
   * 3. Primary `Kwai-Kolors/Kolors-Virtual-Try-On` (`/lo`, 180s timeout)
   * 4. Secondary fallback `levihsu/OOTDiffusion` (`/process_dc` or `/process_hd` with `n_steps: 30`, 180s timeout)
   * 5. Final perspective-aligned Footwear & Eyewear/Accessory compositing pass
   */
  const executeSingleBrowserLook = useCallback(
    async (task: BrowserQueueTask): Promise<void> => {
      const { look, session, cacheKey } = task;
      const {
        tbCm: curTb,
        bbKg: curBb,
        recommendedSize: curSize,
      } = sizingRef.current;

      inFlightKeysRef.current.add(cacheKey);
      setBrowserLoadingMap((prev) => ({ ...prev, [cacheKey]: true }));
      setElapsedSec(0);
      setActiveRenderStartedAt(Date.now());
      setBrowserErrorMap((prev) => {
        if (!prev[cacheKey]) return prev;
        const copy = { ...prev };
        delete copy[cacheKey];
        return copy;
      });

      const setCardLiveStatus = (text: string) => {
        setLiveStatusMap((prev) => ({ ...prev, [cacheKey]: text }));
      };

      try {
        // 1. Fast (< 5s) Server Gemini Styling Audit + HF Token Bridge
        setCardLiveStatus(
          "Menganalisis proporsi & pencahayaan via Gemini AI Stylist..."
        );

        const wornItems = [
          look.atasan,
          look.bawahan,
          look.outer,
          look.alasKaki,
          look.aksesoris,
        ].filter((g): g is GarmentItem => Boolean(g));

        const formattedPayloadItems = wornItems.map((item) => ({
          category: item.kategori,
          name: item.nama,
          color: getColorNameFromHex(item.warnaHex, item.warnaNama),
          hex: item.warnaHex,
          pattern: item.motif,
        }));

        const auditRes = await fetch("/api/gemini-tryon", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            imageBase64: session.preprocessed.imageBase64,
            mimeType: session.preprocessed.mimeType,
            items: formattedPayloadItems,
            tb: curTb,
            bb: curBb,
            recommendedSize: curSize,
          }),
        });

        const auditJson =
          ((await auditRes.json().catch(() => ({}))) as Partial<
            GeminiTryOnResponsePayload
          > & { error?: string }) || {};

        if (!auditRes.ok && auditJson.error) {
          throw new Error(auditJson.error);
        }

        const fitScore =
          typeof auditJson.fitScore === "number" &&
          Number.isFinite(auditJson.fitScore)
            ? Math.min(100, Math.max(0, Math.round(auditJson.fitScore)))
            : 91;
        const stylingVerdict =
          typeof auditJson.stylingVerdict === "string" &&
          auditJson.stylingVerdict.trim()
            ? auditJson.stylingVerdict.trim()
            : "Perpaduan atasan, outer, celana, sepatu, dan aksesoris tampak proporsional serta serasi dari ujung kepala hingga kaki.";
        const lightingFilter =
          typeof auditJson.lightingFilter === "string" &&
          auditJson.lightingFilter.trim()
            ? auditJson.lightingFilter.trim()
            : "Cahaya Studio Alami Seimbang";
        const fabricDrapeNote =
          typeof auditJson.fabricDrapeNote === "string" &&
          auditJson.fabricDrapeNote.trim()
            ? auditJson.fabricDrapeNote.trim()
            : `Jatuh kain ukuran ${curSize} menyesuaikan postur ${curTb} cm / ${curBb} kg dari bahu hingga mata kaki.`;
        const hfToken =
          typeof auditJson.hfToken === "string" ? auditJson.hfToken.trim() : "";

        // 2. Prepare user full-body Blob + High-Res (768x1024) Full-Outfit Collage Blob
        setCardLiveStatus(
          "Menyiapkan kolase studio resolusi tinggi (768×1024)..."
        );
        const personFile = dataUrlToFile(
          session.preprocessed.dataUrl,
          "person-fullbody.jpg"
        );
        const garmentCollageFile =
          await renderBrowserFullOutfitCollageBlob(look);

        // 3. Primary Space: Kwai-Kolors/Kolors-Virtual-Try-On (180s / 3-minute timeout)
        let rawVtonDataUrl: string | null = null;
        let usedSource: TryOnImageSource = "kolors-vton";
        let statusNote = "";
        const spaceErrors: string[] = [];

        setCardLiveStatus(
          "Sedang merender kualitas maksimal via Kolors AI (±1–2 menit)..."
        );

        try {
          rawVtonDataUrl = await withBrowserTimeout(
            runKolorsBrowserVton({
              personFile,
              garmentFile: garmentCollageFile,
              hfToken,
            }),
            BROWSER_SPACE_TIMEOUT_MS,
            "Kolors AI"
          );
          usedSource = "kolors-vton";
          statusNote =
            "Transformasi fotorealistis berhasil dirender langsung via Kolors Virtual Try-On AI.";
        } catch (kolorsErr: unknown) {
          const kolorsReason =
            kolorsErr instanceof Error ? kolorsErr.message : String(kolorsErr);
          spaceErrors.push(`Kolors: ${kolorsReason.slice(0, 80)}`);

          // 4. Secondary Fallback: levihsu/OOTDiffusion (`/process_dc` or `/process_hd`, `n_steps: 30`, 180s timeout)
          setCardLiveStatus(
            "Kolors AI sedang penuh — merender kualitas tinggi via OOTDiffusion HD (±1–2 menit)..."
          );

          try {
            const ootdOut = await withBrowserTimeout(
              runOotDiffusionBrowserVton({
                personFile,
                garmentFile: garmentCollageFile,
                look,
                hfToken,
              }),
              BROWSER_SPACE_TIMEOUT_MS,
              "OOTDiffusion"
            );
            rawVtonDataUrl = ootdOut.imageDataUrl;
            usedSource = "oot-diffusion";
            statusNote = `Kolors AI sibuk — transformasi pakaian berhasil dirender oleh OOTDiffusion (${ootdOut.endpointUsed}, 30 langkah).`;
          } catch (ootdErr: unknown) {
            const ootdReason =
              ootdErr instanceof Error ? ootdErr.message : String(ootdErr);
            spaceErrors.push(`OOTDiffusion: ${ootdReason.slice(0, 80)}`);
          }
        }

        if (!rawVtonDataUrl) {
          const tokenNote = !hfToken ? "; HF_TOKEN kosong" : "";
          throw new Error(
            `Antrean GPU Hugging Face sedang penuh setelah menunggu hingga 3 menit (${spaceErrors.join("; ")}${tokenNote}). Silakan klik 🔄 Ulangi Render.`
          );
        }

        // Ignore stale completion if user replaced photo mid-render
        if (
          activePhotoKeyRef.current &&
          activePhotoKeyRef.current !== session.preprocessed.photoKey
        ) {
          return;
        }

        // 5. Final Head-to-Toe Footwear & Eyewear/Accessory Realism Compositing Pass
        setCardLiveStatus(
          "Menyelaraskan perspektif sepatu & kacamata dari kepala hingga kaki..."
        );
        const compositeImageUrl = await composeHeadToToeRealismPass({
          vtonImageUrl: rawVtonDataUrl,
          session,
          look,
          lightingFilter,
          tryOnSource: usedSource,
        }).catch(() => rawVtonDataUrl!);

        const finalEntry: GeminiTryOnAuditResult = {
          compositeImageUrl,
          generatedImageUrl: rawVtonDataUrl,
          tryOnSource: usedSource,
          tryOnStatusNote: statusNote,
          fitScore,
          lightingFilter,
          fabricDrapeNote,
          stylingVerdict,
        };

        browserCacheRef.current = {
          ...browserCacheRef.current,
          [cacheKey]: finalEntry,
        };
        setBrowserCache((prev) => ({ ...prev, [cacheKey]: finalEntry }));
        onChangeCardCompareMode(cacheKey, "ai");
      } catch (err: unknown) {
        const errMsg =
          err instanceof Error
            ? err.message
            : "Gagal merender Virtual Try-On dari browser.";
        setBrowserErrorMap((prev) => ({ ...prev, [cacheKey]: errMsg }));
      } finally {
        lastJobFinishedAtRef.current = Date.now();
        inFlightKeysRef.current.delete(cacheKey);
        setBrowserLoadingMap((prev) => ({ ...prev, [cacheKey]: false }));
        setActiveRenderStartedAt(null);
      }
    },
    [onChangeCardCompareMode]
  );

  // Sequential worker (`concurrency: 1` + 1000ms GPU breather between Looks)
  const drainBrowserVtonQueue = useCallback(async () => {
    if (isWorkerRunningRef.current) return;
    isWorkerRunningRef.current = true;

    try {
      while (browserQueueRef.current.length > 0) {
        const nextTask = browserQueueRef.current.shift()!;
        syncBrowserQueuePositions();

        if (
          activePhotoKeyRef.current &&
          nextTask.session.preprocessed.photoKey !== activePhotoKeyRef.current
        ) {
          continue;
        }

        if (!nextTask.forceRetry && browserCacheRef.current[nextTask.cacheKey]) {
          onChangeCardCompareMode(nextTask.cacheKey, "ai");
          continue;
        }

        if (lastJobFinishedAtRef.current > 0) {
          const elapsed = Date.now() - lastJobFinishedAtRef.current;
          if (elapsed < 1000) {
            await new Promise<void>((r) =>
              window.setTimeout(r, 1000 - elapsed)
            );
          }
        }

        if (
          activePhotoKeyRef.current &&
          nextTask.session.preprocessed.photoKey !== activePhotoKeyRef.current
        ) {
          continue;
        }

        await executeSingleBrowserLook(nextTask);
      }
    } finally {
      isWorkerRunningRef.current = false;
      syncBrowserQueuePositions();
    }
  }, [executeSingleBrowserLook, onChangeCardCompareMode, syncBrowserQueuePositions]);

  const enqueueLookForSession = useCallback(
    (
      look: CuratedLookVariation,
      session: FullBodyPhotoSession,
      options?: { forceRetry?: boolean }
    ) => {
      if (!session.preprocessed.imageBase64) return;
      const forceRetry = Boolean(options?.forceRetry);
      const cacheKey = buildTryOnCacheKey(
        session.preprocessed.photoKey,
        look.id
      );

      if (!forceRetry && browserCacheRef.current[cacheKey]) {
        const sig = (
          browserCacheRef.current[cacheKey].generatedImageUrl ||
          browserCacheRef.current[cacheKey].compositeImageUrl
        ).slice(-36);
        setTabOverrides((prev) => ({
          ...prev,
          [cacheKey]: { renderedSig: sig, mode: "ai" },
        }));
        onChangeCardCompareMode(cacheKey, "ai");
        return;
      }

      if (
        inFlightKeysRef.current.has(cacheKey) ||
        browserQueueRef.current.some((t) => t.cacheKey === cacheKey)
      ) {
        return;
      }

      browserQueueRef.current.push({
        look,
        session,
        cacheKey,
        forceRetry,
      });
      syncBrowserQueuePositions();
      void drainBrowserVtonQueue();
    },
    [drainBrowserVtonQueue, onChangeCardCompareMode, syncBrowserQueuePositions]
  );

  const handleRenderLookClick = (
    look: CuratedLookVariation,
    options?: { forceRetry?: boolean }
  ) => {
    if (!photoSession || !hasRealPhoto) return;
    enqueueLookForSession(look, photoSession, options);
  };

  const mergedResultForKey = (
    cacheKey: string
  ): GeminiTryOnAuditResult | undefined =>
    browserCache[cacheKey] ?? geminiTryOnCache[cacheKey];

  const isKeyGenerating = (cacheKey: string): boolean =>
    Boolean(browserLoadingMap[cacheKey] || loadingTryOnMap[cacheKey]);

  const queuePosForKey = (cacheKey: string): number =>
    browserQueuePosMap[cacheKey] ?? queuedTryOnMap?.[cacheKey] ?? 0;

  const errorForKey = (cacheKey: string): string | undefined =>
    browserErrorMap[cacheKey] ?? tryOnErrorMap[cacheKey];

  const displayedCompletedCount = photoSession
    ? displayedLooks.filter((look) =>
        Boolean(
          mergedResultForKey(
            buildTryOnCacheKey(photoSession.preprocessed.photoKey, look.id)
          )
        )
      ).length
    : 0;

  const isAnyDisplayedLookBusy = photoSession
    ? displayedLooks.some((look) => {
        const ck = buildTryOnCacheKey(
          photoSession.preprocessed.photoKey,
          look.id
        );
        return isKeyGenerating(ck) || queuePosForKey(ck) > 0;
      })
    : false;

  const isBatchRunning =
    Boolean(batchProgress?.isRunning) || isAnyDisplayedLookBusy;

  const handleBatchGenerateTwoLooks = () => {
    if (!photoSession || !hasRealPhoto || isAnalyzing || isBatchRunning) return;
    for (const look of displayedLooks) {
      enqueueLookForSession(look, photoSession);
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
        ? "MediaPipe PoseLandmarker mendeteksi mata, bahu, hingga mata kaki — siap merender langsung ke GPU AI (batas tunggu hingga 3 menit)!"
        : isDemoSilhouette
          ? "Siluet studio full-body dimuat — siap menguji transformasi Full-Body AI pada 2 Look Utama."
          : "Titik pose memakai penyelarasan proporsional otomatis. Unggah foto seluruh badan dari kepala hingga kaki untuk hasil optimal.";

      const nextSession: FullBodyPhotoSession = {
        preprocessed,
        rawPoseLandmarks: detectedRawLandmarks,
        overlayLandmarks,
        poseValidation,
        poseNote,
        isDemoSilhouette,
      };

      // Clear stale browser queue items from any previous photo
      activePhotoKeyRef.current = preprocessed.photoKey;
      browserQueueRef.current = browserQueueRef.current.filter(
        (t) => t.session.preprocessed.photoKey === preprocessed.photoKey
      );
      syncBrowserQueuePositions();

      onPhotoSessionChange(nextSession);

      if (localAutoRenderRef.current && !isDemoSilhouette) {
        for (const look of displayedLooksRef.current.slice(0, 2)) {
          enqueueLookForSession(look, nextSession);
        }
      }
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
    setInternalLightbox({ look, cacheKey });
    setLightboxSliderPct(50);
  };

  const activeModalData = useMemo(() => {
    if (!internalLightbox || !photoSession) return null;
    const audit =
      browserCache[internalLightbox.cacheKey] ??
      geminiTryOnCache[internalLightbox.cacheKey];
    if (!audit) return null;
    const look = internalLightbox.look;
    const finishedAiUrl = audit.compositeImageUrl || audit.generatedImageUrl;
    const isModalLoading = Boolean(
      browserLoadingMap[internalLightbox.cacheKey] ||
        loadingTryOnMap[internalLightbox.cacheKey]
    );
    const modalQueuePos =
      browserQueuePosMap[internalLightbox.cacheKey] ??
      queuedTryOnMap?.[internalLightbox.cacheKey] ??
      0;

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
    browserCache,
    geminiTryOnCache,
    browserLoadingMap,
    loadingTryOnMap,
    browserQueuePosMap,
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

      {/* Upload / Header Action Card */}
      <div className="rounded-2xl bg-white border border-[#E2E8F0] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2 w-full">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full px-3 py-1 inline-block w-fit bg-[#0F5132]/10 text-[#0F5132] text-[11px] font-bold">
                ✨ Koneksi Langsung GPU AI (Hingga 3 Menit) • 2 Look Utama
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
              Terhubung langsung dari browser ke Hugging Face GPU (Kolors Virtual Try-On &amp; OOTDiffusion HD dengan batas tunggu leluasa 3 menit tanpa terpotong server), lengkap dengan penyelarasan perspektif sepatu &amp; kacamata.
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
                  : "Render berurutan 2 Look Utama secara otomatis (concurrency: 1, batas tunggu 3 menit/Look)"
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

            <label className="inline-flex items-center gap-2 px-2.5 py-2 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-[11px] font-semibold text-slate-600 hover:text-[#0F172A] select-none cursor-pointer">
              <input
                type="checkbox"
                checked={localAutoRender}
                onChange={(e) => setLocalAutoRender(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-slate-300 accent-[#0F5132] cursor-pointer shrink-0"
              />
              <span>Otomatis render 2 Look saat foto diunggah</span>
            </label>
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
                {photoSession.preprocessed.width}×
                {photoSession.preprocessed.height}px • JPEG 80%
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
              Sambil memilih foto, Anda sudah dapat memeriksa pratinjau{" "}
              <strong>👕 Desain Outfit 2D</strong> untuk 2 Look Utama di bawah ini.
            </p>
          </div>
        </div>
      )}

      {/* 2 HIGH-IMPACT CURATED OUTFIT LOOKS GALLERY */}
      {!isAnalyzing && displayedLooks.length > 0 && (
        <div className="space-y-4">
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
                ? mergedResultForKey(cacheKey)
                : undefined;
              const finishedAiImageUrl =
                cachedAiResult?.compositeImageUrl ||
                cachedAiResult?.generatedImageUrl;
              const renderedSig = finishedAiImageUrl
                ? finishedAiImageUrl.slice(-36)
                : "";

              const isGenerating = hasRealPhoto && isKeyGenerating(cacheKey);
              const queuePosition = hasRealPhoto ? queuePosForKey(cacheKey) : 0;
              const isQueued = !isGenerating && queuePosition > 0;
              const cardError = hasRealPhoto ? errorForKey(cacheKey) : undefined;
              const liveStatus =
                liveStatusMap[cacheKey] ||
                "Sedang merender kualitas maksimal via Kolors AI (±1–2 menit)...";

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
                            handleRenderLookClick(look);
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
                          Diproses satu per satu (concurrency: 1) untuk menjaga kualitas maksimal GPU AI...
                        </p>
                      </div>
                    )}

                    {/* Active 3-Minute Browser VTON Rendering Overlay with Live Status */}
                    {isGenerating && (
                      <div className="absolute inset-0 bg-slate-900/68 backdrop-blur-[2px] flex flex-col items-center justify-center p-4 text-center gap-2.5 text-white z-20">
                        <Loader2 className="w-7 h-7 text-[#10B981] animate-spin" />
                        <p className="text-xs font-bold leading-snug max-w-[17rem]">
                          {liveStatus}
                        </p>
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 border border-white/20 text-[10px] font-semibold text-[#A7F3D0]">
                          <Clock className="w-3 h-3 shrink-0" />
                          <span>
                            Waktu berjalan: {formatElapsedId(elapsedSec)} • Batas leluasa 3 menit
                          </span>
                        </div>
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
                              handleRenderLookClick(look, { forceRetry: true })
                            }
                            className="w-full py-2.5 px-3 rounded-xl bg-white hover:bg-rose-50 disabled:opacity-55 disabled:cursor-not-allowed border border-rose-300 text-rose-950 text-xs font-bold whitespace-nowrap transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                          >
                            <span>🔄 Ulangi Render</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={!hasRealPhoto || isGenerating || isQueued}
                            onClick={() => handleRenderLookClick(look)}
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
                              handleRenderLookClick(look, { forceRetry: true })
                            }
                            title="Render ulang Look ini langsung ke GPU AI"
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

            <div className="p-4 sm:p-6 overflow-y-auto space-y-4 bg-white">
              {lightboxMode === "side-by-side" ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                    handleRenderLookClick(activeModalData.look, {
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
