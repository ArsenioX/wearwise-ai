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
import {
  type GarmentCategory,
  type GarmentItem,
  type WeatherCondition,
} from "@/context/WardrobeContext";
import { type GarmentSizeLabel } from "@/lib/bodyProfile";
import { parseStylistPrompt, solveOutfits } from "@/lib/stylistEngine";
import { type Point2D } from "@/lib/poseOutfitOverlay";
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
  compositeImageUrl: string;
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

/**
 * Maps each garment item strictly by name/category/color to its exact real studio
 * product photo in `/public/garments/*.jpg` (never `.jpeg` or `.avif`).
 */
export function mapGarmentToStudioPhotoUrl(
  item: Pick<GarmentItem, "nama" | "kategori" | "warnaNama" | "warnaHex">
): string {
  const n = (item.nama || "").toLowerCase();
  const cat = (item.kategori || "").toLowerCase();
  const col = `${item.warnaNama || ""} ${item.warnaHex || ""}`.toLowerCase();
  const combined = `${n} ${col}`;

  // Blazer / Outer Abu-Abu -> /garments/garment-1%20(1).jpg
  if (
    cat === "outer" ||
    cat.includes("outer") ||
    n.includes("blazer") ||
    n.includes("jaket") ||
    n.includes("bomber") ||
    n.includes("hoodie") ||
    n.includes("kardigan") ||
    n.includes("cardigan")
  ) {
    return "/garments/garment-1%20(1).jpg";
  }

  // Bawahan / Pants / Shorts
  if (
    cat === "bawahan" ||
    cat.includes("bottom") ||
    n.includes("celana") ||
    n.includes("chino") ||
    n.includes("jeans") ||
    n.includes("denim") ||
    n.includes("short")
  ) {
    // Celana Pendek -> /garments/garment-1%20(12).jpg
    if (n.includes("pendek") || n.includes("short")) {
      return "/garments/garment-1%20(12).jpg";
    }
    // Celana Chino Cream / Beige -> /garments/garment-1%20(2).jpg
    if (
      n.includes("chino") ||
      combined.includes("cream") ||
      combined.includes("krem") ||
      combined.includes("beige")
    ) {
      return "/garments/garment-1%20(2).jpg";
    }
    // Celana Jeans Light Blue -> /garments/garment-1%20(16).jpg
    if (
      combined.includes("light blue") ||
      combined.includes("biru muda") ||
      combined.includes("light denim")
    ) {
      return "/garments/garment-1%20(16).jpg";
    }
    // Celana Jeans Hitam (or Celana Bahan Hitam) -> /garments/garment-1%20(15).jpg
    if (combined.includes("hitam") || combined.includes("black")) {
      return "/garments/garment-1%20(15).jpg";
    }
    // Celana Jeans Dark Blue -> /garments/garment-1%20(5).jpg
    if (
      n.includes("jeans") ||
      n.includes("denim") ||
      combined.includes("dark blue") ||
      combined.includes("biru") ||
      combined.includes("navy")
    ) {
      return "/garments/garment-1%20(5).jpg";
    }
    return "/garments/garment-1%20(2).jpg";
  }

  // Alas Kaki / Footwear
  if (
    cat === "alas kaki" ||
    cat.includes("footwear") ||
    cat.includes("shoe") ||
    n.includes("sneaker") ||
    n.includes("sepatu") ||
    n.includes("sandal") ||
    n.includes("slide")
  ) {
    // Sandal Slide Hitam -> /garments/garment-1%20(3).jpg
    if (n.includes("sandal") || n.includes("slide")) {
      return "/garments/garment-1%20(3).jpg";
    }
    // Sneakers Putih Sport -> /garments/garment-1%20(14).jpg
    if (n.includes("sport") || n.includes("running") || n.includes("lari")) {
      return "/garments/garment-1%20(14).jpg";
    }
    // Sneakers Putih Klasik -> /garments/garment-1%20(6).jpg
    if (n.includes("sneaker") || n.includes("sepatu")) {
      return "/garments/garment-1%20(6).jpg";
    }
    return "/garments/garment-1%20(1).jpg";
  }

  // Atasan / Tops
  if (
    cat === "atasan" ||
    cat.includes("top") ||
    n.includes("kemeja") ||
    n.includes("oxford") ||
    n.includes("kaos") ||
    n.includes("polo") ||
    n.includes("t-shirt") ||
    n.includes("tee")
  ) {
    // Kemeja Oxford Putih -> /garments/garment-1%20(4).jpg
    if (n.includes("kemeja") || n.includes("oxford") || n.includes("flanel")) {
      return "/garments/garment-1%20(4).jpg";
    }
    // Kaos Polo Putih -> /garments/garment-1%20(8).jpg
    if (n.includes("polo")) {
      return "/garments/garment-1%20(8).jpg";
    }
    // Kaos Oversized Hitam -> /garments/garment-1%20(10).jpg
    if (
      n.includes("oversized") ||
      combined.includes("hitam") ||
      combined.includes("black")
    ) {
      return "/garments/garment-1%20(10).jpg";
    }
    // Kaos Abu-Abu -> /garments/garment-1%20(7).jpg
    if (
      combined.includes("abu") ||
      combined.includes("grey") ||
      combined.includes("gray") ||
      combined.includes("slate") ||
      combined.includes("charcoal")
    ) {
      return "/garments/garment-1%20(7).jpg";
    }
    // Kaos Putih -> /garments/garment-1%20(9).jpg
    if (combined.includes("putih") || combined.includes("white")) {
      return "/garments/garment-1%20(9).jpg";
    }
    return "/garments/garment-1%20(4).jpg";
  }

  // Fallback for any other item (e.g., accessories) -> /garments/garment-1%20(1).jpg
  return "/garments/garment-1%20(1).jpg";
}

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

/**
 * Renders ONLY clean MediaPipe pose skeleton dots over the user's photo (zero vector garments).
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
      preferAccKeyword: "jam",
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
      const matchedAcc =
        AccessoriesPool.find((a) =>
          a.nama.toLowerCase().includes(sc.preferAccKeyword)
        ) ??
        candidate.aksesoris ??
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

/**
 * Clean real studio product photo card (`object-contain bg-white`) with `<a href={imgSrc} download>` button.
 */
function RealStudioGarmentCard({
  label,
  item,
  compact = false,
}: {
  label: string;
  item: GarmentItem;
  compact?: boolean;
}) {
  const imgSrc = mapGarmentToStudioPhotoUrl(item);

  if (compact) {
    return (
      <div className="inline-flex items-center gap-1.5 pl-1.5 pr-1 py-1 rounded-xl bg-white border border-[#E2E8F0] shadow-2xs">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={imgSrc}
          alt={item.nama}
          className="w-7 h-7 rounded-md object-contain bg-white border border-slate-100 shrink-0"
        />
        <div className="min-w-0 pr-0.5">
          <p className="text-[9px] font-bold uppercase tracking-wide text-[#0F5132] leading-none">
            {label}
          </p>
          <p className="text-[10.5px] font-semibold text-[#0F172A] truncate max-w-[7.2rem] leading-tight mt-0.5">
            {item.nama}
          </p>
        </div>
        <a
          href={imgSrc}
          download
          onClick={(e) => e.stopPropagation()}
          title={`Unduh foto produk ${item.nama}`}
          aria-label={`Unduh foto produk ${item.nama}`}
          className="w-5 h-5 rounded-md bg-[#F8FAFC] hover:bg-[#ECFDF5] border border-[#E2E8F0] text-[#0F5132] flex items-center justify-center shrink-0 transition-colors"
        >
          <Download className="w-2.5 h-2.5" />
        </a>
      </div>
    );
  }

  return (
    <div className="relative rounded-xl bg-white border border-[#E2E8F0] p-2 shadow-2xs flex flex-col items-center justify-between gap-1">
      <a
        href={imgSrc}
        download
        onClick={(e) => e.stopPropagation()}
        title={`Unduh foto produk ${item.nama}`}
        aria-label={`Unduh foto produk ${item.nama}`}
        className="absolute top-1.5 right-1.5 z-10 w-6 h-6 rounded-lg bg-white/95 hover:bg-[#ECFDF5] border border-[#E2E8F0] text-[#0F5132] flex items-center justify-center shadow-2xs transition-colors"
      >
        <Download className="w-3 h-3" />
      </a>

      <div className="w-full h-22 sm:h-24 flex items-center justify-center bg-white rounded-lg overflow-hidden p-1">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={imgSrc}
          alt={item.nama}
          className="w-full h-full object-contain bg-white"
        />
      </div>

      <div className="w-full text-center px-1">
        <p className="text-[9px] font-extrabold uppercase tracking-wider text-[#0F5132] leading-none">
          {label}
        </p>
        <p className="text-[10px] font-bold text-[#0F172A] truncate leading-tight mt-0.5">
          {item.nama}
        </p>
      </div>
    </div>
  );
}

/**
 * Clean 2D Studio Product Photo Board displayed inside each Look card by default
 * before AI rendering finishes (using real `/garments/garment-1%20(...).jpg` photos, zero vector drawings).
 */
function OutfitRealProductBoard({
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

  const primaryCards = [
    look.outer ? { label: "Outer", item: look.outer } : null,
    look.atasan ? { label: "Atasan", item: look.atasan } : null,
    look.bawahan ? { label: "Celana", item: look.bawahan } : null,
    look.alasKaki ? { label: "Sepatu", item: look.alasKaki } : null,
  ].filter(
    (entry): entry is { label: string; item: GarmentItem } => Boolean(entry)
  );

  return (
    <div className="relative w-full h-full bg-gradient-to-b from-white via-[#F8FAFC] to-[#F1F5F9] p-3 flex flex-col justify-between gap-2 overflow-hidden">
      {/* Top Status Bar */}
      <div className="flex items-center justify-between gap-2">
        {hasRealPhoto && userThumbUrl ? (
          <div className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-0.5 rounded-full bg-white border border-[#10B981]/35 shadow-2xs">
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
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-[#E2E8F0] text-[10px] font-bold text-slate-600 shadow-2xs">
            <span>👕 Foto Produk Studio Asli • Size {recommendedSize}</span>
          </span>
        )}

        <span className="text-[10px] font-semibold text-slate-400">
          Klik ⬇ untuk unduh item
        </span>
      </div>

      {/* 2x2 Real Studio Garment Photo Grid (`object-contain bg-white`) */}
      <div className="flex-1 grid grid-cols-2 gap-2.5 items-stretch">
        {primaryCards.slice(0, 4).map(({ label, item }) => (
          <RealStudioGarmentCard
            key={`${look.id}-board-${label}-${item.id}`}
            label={label}
            item={item}
          />
        ))}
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
  void onOpenLightbox;
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [analyzingStatus, setAnalyzingStatus] = useState<string>("");
  const [showLandmarks, setShowLandmarks] = useState<boolean>(false);
  const [poseSkeleton, setPoseSkeleton] = useState<{
    src: string;
    url: string;
  } | null>(null);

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

  const handleBatchGenerateTwoLooks = () => {
    if (!hasRealPhoto || isAnalyzing || isBatchRunning) return;
    void onGenerateAllLooks;
    for (const look of displayedLooks) {
      onRenderGeminiLook(look);
    }
  };

  // Close Before/After Lightbox on Escape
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
      "Mengoptimalkan foto (maks 768px JPEG) & mendeteksi titik pose tubuh MediaPipe..."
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
        ? "MediaPipe PoseLandmarker mendeteksi postur tubuh — 2 Look Utama siap dirender dengan foto produk studio asli!"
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
    link.download = `wearwise-fullbody-ai-look-${look.peringkat}-skor-${look.skor}.${ext}`;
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
    const audit = geminiTryOnCache[internalLightbox.cacheKey];
    if (!audit) return null;
    const look = internalLightbox.look;
    const finishedAiUrl = audit.generatedImageUrl || audit.compositeImageUrl;
    const isModalLoading = Boolean(loadingTryOnMap[internalLightbox.cacheKey]);
    const modalQueuePos = queuedTryOnMap?.[internalLightbox.cacheKey] ?? 0;

    const modalItems = [
      { label: "Outer", item: look.outer },
      { label: "Atasan", item: look.atasan },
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

      {/* Upload / Header Action Card */}
      <div className="rounded-2xl bg-white border border-[#E2E8F0] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2 w-full">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full px-3 py-1 inline-block w-fit bg-[#0F5132]/10 text-[#0F5132] text-[11px] font-bold">
                ✨ Foto Produk Studio Asli + Full-Body AI • 2 Look Utama
              </span>

              {hasRealPhoto && photoSession?.preprocessed.wasEnhanced && (
                <span className="rounded-full px-3 py-1 inline-block w-fit bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-semibold">
                  ✨ Pencahayaan &amp; ketajaman foto dioptimalkan otomatis
                </span>
              )}
            </div>

            <h3 className="text-sm sm:text-base font-bold text-[#0F172A] w-full">
              Transformasi Fotorealistis Berbasis Foto Produk Asli Lemari Digital
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed w-full">
              Menampilkan foto produk asli setiap item pakaian dan mengirimkan aset studio nyata langsung ke mesin Virtual Try-On AI untuk menghasilkan simulasi foto full-body tanpa hambatan.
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
                Unggah foto berdiri seluruh badan (kepala hingga kaki) untuk mengaktifkan render Foto Realistis AI pada 2 Look Utama di bawah.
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
            Menyiapkan 2 kurasi Look terbaik beserta foto produk asli...
          </p>
        </div>
      )}

      {/* Initial Upload Dropzone When Real Photo Is Not Uploaded Yet */}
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
              Periksa foto produk studio asli pada kartu di bawah atau unduh tiap item pakaian kapan saja.
            </p>
          </div>
        </div>
      )}

      {/* 2 CURATED OUTFIT LOOKS GALLERY */}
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
                      Sebagian titik sendi kurang terlihat jelas. Pastikan foto menampilkan seluruh badan dari kepala hingga kaki untuk hasil optimal.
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
              const finishedAiImageUrl =
                cachedAiResult?.generatedImageUrl ||
                cachedAiResult?.compositeImageUrl;
              const renderedSig = finishedAiImageUrl
                ? finishedAiImageUrl.slice(-36)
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
                { label: "Outer", item: look.outer },
                { label: "Atasan", item: look.atasan },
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
                            ? "Tampilkan Foto Realistis AI"
                            : hasRealPhoto
                              ? "Klik untuk merender Foto Realistis AI"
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

                  {/* Card Viewport: Photorealistic AI Photo OR Real Studio Product Photo Grid */}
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
                        className={`w-full h-full object-contain bg-white transition-transform duration-200 ${
                          canOpenBeforeAfter ? "group-hover:scale-[1.02]" : ""
                        }`}
                      />
                    ) : (
                      <OutfitRealProductBoard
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
                          Diproses berurutan (concurrency: 1) menggunakan foto produk studio asli...
                        </p>
                      </div>
                    )}

                    {/* Active Rendering Overlay */}
                    {isGenerating && (
                      <div className="absolute inset-0 bg-slate-900/65 backdrop-blur-[2px] flex flex-col items-center justify-center p-4 text-center gap-2.5 text-white z-20">
                        <Loader2 className="w-7 h-7 text-[#10B981] animate-spin" />
                        <p className="text-xs font-bold">
                          Merender Foto Realistis AI dari Aset Studio Asli...
                        </p>
                        <p className="text-[11px] text-slate-200 leading-snug max-w-[16rem]">
                          Memadukan foto produk nyata ukuran {recommendedSize} dengan postur &amp; pencahayaan Anda...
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
                        title="Unduh Foto Realistis AI"
                        className="absolute bottom-2.5 right-2.5 z-10 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/95 hover:bg-white border border-[#E2E8F0] text-[#0F172A] text-[11px] font-bold shadow-xs cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5 text-[#0F5132]" />
                        <span>Unduh AI</span>
                      </button>
                    )}
                  </div>

                  {/* Card Footer: Real Studio Garment Mini-Cards (with download links), Verdict & Stacked Buttons */}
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

                      {/* Real Product Photo Garment Cards with `<a href={imgSrc} download>` */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {outfitSlots.map(({ label, item }) => (
                          <RealStudioGarmentCard
                            key={`${look.id}-chip-${label}-${item.id}`}
                            label={label}
                            item={item}
                            compact
                          />
                        ))}
                      </div>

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

                      {/* Audit AI Stylist Verdict */}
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
                            title="Render ulang Look ini"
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

      {/* BEFORE VS. AFTER (FOTO ASLI VS. HASIL AI) LIGHTBOX MODAL */}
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
                    <span>Foto Asli vs. Hasil AI</span>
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
                        <span>Hasil AI (Sesudah)</span>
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
                        className="max-w-full max-h-full object-contain bg-white rounded-lg"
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
                      className="absolute inset-0 w-full h-full object-contain bg-white"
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
                      Hasil AI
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
                    <RealStudioGarmentCard
                      key={`modal-${label}-${item.id}`}
                      label={label}
                      item={item}
                      compact
                    />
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
