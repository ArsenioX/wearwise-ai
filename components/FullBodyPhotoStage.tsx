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
  Image as ImageIcon,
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

export type TryOnCompareViewMode = "ai" | "original";

export type TryOnImageSource =
  | "idm-vton"
  | "cat-vton"
  | "kolors-vton"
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
 * Renders ONLY clean MediaPipe pose landmarks over the user's photo (never boxy vector clothes).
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
 * Selects the top 2 high-impact, head-to-toe curated Looks from the user's wardrobe:
 * - Look #1: Smart Casual / Semi-Formal (layered outerwear/shirt + tailored pants + sneakers)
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

  for (const sc of scenarioPrompts) {
    if (results.length >= 2) break;
    const ctx = parseStylistPrompt(sc.prompt, cuacaAktif);
    const solved = solveOutfits(ctx, items);

    // Prefer a candidate with distinct Top & Bottom from Look #1 so both Looks show contrasting head-to-toe styles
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
      const matchedShoe = candidate.alasKaki ?? ShoesPool[0] ?? null;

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

  // Fallback if wardrobe has very few items so 2 distinct Looks are still guaranteed when possible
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

export default function FullBodyPhotoStage({
  items,
  cuacaAktif,
  curatedLooks,
  outfitCollagePreviews,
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

  // Render optional pose-landmark skeleton preview (clean skeleton dots only — NEVER boxy vector clothes)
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
        ? "MediaPipe PoseLandmarker mendeteksi bahu, mata, hingga pergelangan kaki — 2 Look Utama siap dirender Full-Body AI!"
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
                ✨ Full-Body AI Try-On • 2 Look Utama
              </span>

              {hasRealPhoto && photoSession?.preprocessed.wasEnhanced && (
                <span className="rounded-full px-3 py-1 inline-block w-fit bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-semibold">
                  ✨ Pencahayaan &amp; ketajaman foto dioptimalkan otomatis
                </span>
              )}
            </div>

            <h3 className="text-sm sm:text-base font-bold text-[#0F172A] w-full">
              Transformasi Pakaian Ujung Kepala hingga Kaki untuk 2 Look Utama
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed w-full">
              Menggunakan AI Virtual Try-On (IDM-VTON) berlapis untuk mengganti outer, atasan, dan celana secara fotorealistis, lengkap dengan penyelarasan sepatu &amp; kacamata.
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
                  : "Render berurutan 2 Look Utama secara otomatis (ramah kuota ZeroGPU)"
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
              <span>Silakan unggah foto full-body asli terlebih dahulu</span>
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

      {/* Initial Upload Dropzone When Real Photo Is Not Uploaded Yet */}
      {!isAnalyzing && !hasRealPhoto && (
        <div
          onClick={() => fileInputRef.current?.click()}
          className="rounded-3xl border-2 border-dashed border-[#0F5132]/30 bg-white hover:bg-[#0F5132]/[0.02] p-8 text-center space-y-2.5 cursor-pointer transition-colors"
        >
          <div className="w-12 h-12 rounded-2xl bg-[#0F5132]/10 text-[#0F5132] flex items-center justify-center mx-auto">
            <ImageUp className="w-6 h-6" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <p className="text-sm sm:text-base font-bold text-[#0F172A]">
              Ketuk di sini untuk memilih foto berdiri seluruh badan (Full-Body)
            </p>
            <p className="text-xs text-slate-500 leading-relaxed">
              Unggah foto asli dari ujung kepala hingga kaki untuk mengaktifkan render fotorealistis AI pada 2 Look Utama di bawah ini.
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
                      Sebagian titik sendi kurang terlihat jelas. Pastikan foto menampilkan seluruh badan dari kepala hingga kaki untuk akurasi sepatu &amp; celana yang maksimal.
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
              const cachedAiImageUrl = cachedAiResult?.compositeImageUrl;
              const isGenerating =
                hasRealPhoto && Boolean(loadingTryOnMap[cacheKey]);
              const queuePosition = hasRealPhoto
                ? (queuedTryOnMap?.[cacheKey] ?? 0)
                : 0;
              const isQueued = !isGenerating && queuePosition > 0;
              const cardError = hasRealPhoto
                ? tryOnErrorMap[cacheKey]
                : undefined;
              const collageThumbUrl = outfitCollagePreviews?.[look.id];

              const activeCompareMode: TryOnCompareViewMode = cachedAiImageUrl
                ? (cardCompareModes[cacheKey] ?? "ai")
                : "original";
              const isShowingAi =
                Boolean(cachedAiImageUrl) && activeCompareMode === "ai";

              // Show either the photorealistic VTON photo or the clean uploaded photo (with optional pose dots).
              const cleanOriginalOrSkeleton =
                hasRealPhoto && photoSession
                  ? showLandmarks && poseSkeletonUrl
                    ? poseSkeletonUrl
                    : photoSession.preprocessed.dataUrl
                  : "";
              const displayedImageSrc = isShowingAi
                ? cachedAiImageUrl
                : cleanOriginalOrSkeleton;

              const canOpenBeforeAfter =
                hasRealPhoto &&
                isShowingAi &&
                Boolean(cachedAiImageUrl) &&
                !isGenerating &&
                !isQueued &&
                Boolean(onOpenLightbox);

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

                  {/* Quick Toggle: Foto Realistis AI vs Foto Asli (no boxy vector tab!) */}
                  {cachedAiResult && (
                    <div className="px-3.5 py-2 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between gap-2">
                      <div className="inline-flex flex-1 items-center p-0.5 rounded-xl bg-white border border-[#E2E8F0]">
                        <button
                          type="button"
                          onClick={() =>
                            onChangeCardCompareMode(cacheKey, "ai")
                          }
                          className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                            isShowingAi
                              ? "bg-[#0F5132] text-white shadow-2xs"
                              : "text-slate-600 hover:text-[#0F172A]"
                          }`}
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>Foto Realistis AI</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onChangeCardCompareMode(cacheKey, "original")
                          }
                          className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                            !isShowingAi
                              ? "bg-[#0F5132] text-white shadow-2xs"
                              : "text-slate-600 hover:text-[#0F172A]"
                          }`}
                        >
                          <ImageIcon className="w-3 h-3" />
                          <span>Foto Asli</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Full-Body Photo Viewport */}
                  <div
                    onClick={
                      canOpenBeforeAfter
                        ? () => onOpenLightbox?.(look, cacheKey)
                        : undefined
                    }
                    role={canOpenBeforeAfter ? "button" : undefined}
                    tabIndex={canOpenBeforeAfter ? 0 : undefined}
                    onKeyDown={
                      canOpenBeforeAfter
                        ? (e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              onOpenLightbox?.(look, cacheKey);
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
                    {displayedImageSrc ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={displayedImageSrc}
                        alt={`Look ${look.peringkat} - ${look.judul}`}
                        className={`w-full h-full object-contain transition-transform duration-200 ${
                          canOpenBeforeAfter ? "group-hover:scale-[1.02]" : ""
                        }`}
                      />
                    ) : (
                      <div
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full h-full flex flex-col items-center justify-center p-6 text-center gap-2.5 cursor-pointer hover:bg-slate-200/50 transition-colors"
                      >
                        <div className="w-11 h-11 rounded-2xl bg-white border border-[#E2E8F0] text-[#0F5132] flex items-center justify-center shadow-2xs">
                          <ImageUp className="w-5 h-5" />
                        </div>
                        <p className="text-xs font-bold text-[#0F172A]">
                          Silakan unggah foto full-body asli terlebih dahulu
                        </p>
                        <p className="text-[11px] text-slate-500 max-w-[14rem] leading-relaxed">
                          Ketuk untuk memilih foto berdiri agar Look #{look.peringkat} siap dirender AI.
                        </p>
                      </div>
                    )}

                    {/* Clean Studio Outfit Flat-Lay Preview Inset before AI is rendered */}
                    {hasRealPhoto &&
                      !cachedAiResult &&
                      !isGenerating &&
                      !isQueued &&
                      collageThumbUrl && (
                        <div className="pointer-events-none absolute top-2.5 right-2.5 w-20 sm:w-24 rounded-xl bg-white/95 backdrop-blur-xs border border-[#E2E8F0] p-1.5 shadow-sm flex flex-col items-center gap-1">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={collageThumbUrl}
                            alt={`Kolase Pakaian ${look.judul}`}
                            className="w-full h-24 object-contain rounded-lg bg-white"
                          />
                          <span className="text-[9px] font-bold text-[#0F5132] text-center leading-tight">
                            Input Outfit AI
                          </span>
                        </div>
                      )}

                    {/* Status Pill before AI Render */}
                    {hasRealPhoto &&
                      !cachedAiResult &&
                      !isGenerating &&
                      !isQueued &&
                      !cardError && (
                        <span className="pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-900/75 backdrop-blur-xs text-white text-[10px] font-semibold">
                          <Sparkles className="w-3 h-3 text-[#10B981] shrink-0" />
                          <span>Foto Asli • Siap Render AI</span>
                        </span>
                      )}

                    {/* Ambient Lighting Tag on Rendered AI Photo */}
                    {isShowingAi &&
                      cachedAiResult &&
                      !isGenerating &&
                      !isQueued && (
                        <span className="pointer-events-none absolute top-2.5 left-2.5 max-w-[70%] truncate inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-900/75 backdrop-blur-xs text-white text-[10px] font-semibold shadow-2xs">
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
                      <div className="absolute inset-0 bg-slate-900/45 backdrop-blur-[1.5px] flex flex-col items-center justify-center p-4 text-center gap-2 text-white">
                        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-900/85 border border-white/20 text-xs font-bold shadow-sm">
                          <Clock className="w-3.5 h-3.5 text-[#F59E0B] animate-pulse shrink-0" />
                          <span>Antrean Render AI #{queuePosition}</span>
                        </div>
                        <p className="text-[11px] text-slate-100 leading-snug max-w-[15rem]">
                          Diproses berurutan (concurrency: 1) untuk menjaga kuota Hugging Face ZeroGPU...
                        </p>
                      </div>
                    )}

                    {/* Active Full-Body VTON Rendering Overlay */}
                    {isGenerating && (
                      <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-[2px] flex flex-col items-center justify-center p-4 text-center gap-2.5 text-white">
                        <Loader2 className="w-7 h-7 text-[#10B981] animate-spin" />
                        <p className="text-xs font-bold">
                          Merender Foto AI (IDM-VTON + Gemini Stylist)...
                        </p>
                        <p className="text-[11px] text-slate-200 leading-snug max-w-[16rem]">
                          Mengganti pakaian berlapis ukuran {recommendedSize} serta menyelaraskan sepatu &amp; kacamata...
                        </p>
                      </div>
                    )}

                    {/* Download Button (only once genuine AI photo is ready) */}
                    {cachedAiImageUrl && !isGenerating && !isQueued && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDownloadImage(look, cachedAiImageUrl);
                        }}
                        title="Unduh Foto Realistis AI"
                        className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/95 hover:bg-white border border-[#E2E8F0] text-[#0F172A] text-[11px] font-bold shadow-xs cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5 text-[#0F5132]" />
                        <span>Unduh AI</span>
                      </button>
                    )}
                  </div>

                  {/* Card Footer: Head-to-Toe Item Chips, Clean Error Banner (when GPU busy), Verdict & Actions */}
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
                            </p>
                          )}
                          <p className="text-[10px] text-slate-600 leading-snug pt-1 border-t border-[#10B981]/15">
                            <strong className="text-[#0F5132]">Jatuh Kain:</strong>{" "}
                            {cachedAiResult.fabricDrapeNote}
                          </p>
                        </div>
                      )}
                    </div>

                    <div className="mt-auto flex flex-col gap-2 w-full">
                      {!hasRealPhoto && (
                        <p className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 text-center">
                          Silakan unggah foto full-body asli terlebih dahulu
                        </p>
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
                              <span>✨ Render Foto AI</span>
                            )}
                          </button>
                        )
                      ) : (
                        <>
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
                              handleDownloadImage(look, cachedAiImageUrl)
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
    </div>
  );
}
