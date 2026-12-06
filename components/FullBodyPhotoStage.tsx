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
  Wand2,
  Loader2,
  AlertTriangle,
  Layers,
  Sun,
  Clock,
  Maximize2,
} from "lucide-react";
import {
  type GarmentCategory,
  type GarmentItem,
  type WeatherCondition,
} from "@/context/WardrobeContext";
import {
  calculateBodyProfile,
  type GarmentSizeLabel,
} from "@/lib/bodyProfile";
import { parseStylistPrompt, solveOutfits } from "@/lib/stylistEngine";
import {
  drawFootwearOverlay,
  drawLayer1Bawahan,
  drawLayer2Atasan,
  drawLayer3Accessory,
  drawLayer3Outer,
  type Point2D,
} from "@/lib/poseOutfitOverlay";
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

export type TryOnCompareViewMode = "ai" | "vector";

export type TryOnImageSource =
  | "idm-vton"
  | "kolors-vton"
  | "oot-diffusion"
  | "canvas-fallback";

export interface GeminiTryOnAuditResult {
  /** Image displayed in "Foto Realistis AI" mode (HF try-on photo or local canvas composite fallback). */
  compositeImageUrl: string;
  /** Real photorealistic try-on photo from Hugging Face Spaces (null when the canvas fallback was used). */
  generatedImageUrl: string | null;
  tryOnSource: TryOnImageSource;
  /** True when external Hugging Face GPU spaces were busy/unavailable and local canvas composite fallback is used. */
  isFallback: boolean;
  tryOnStatusNote: string;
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
  onVectorPreviewsChange?: (previews: Record<string, string>) => void;
}

const WASM_CDN_PRIMARY =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm";
const WASM_CDN_FALLBACK =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm";
const POSE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

/**
 * Generates proportional 33-landmark fallback coordinates when a synthetic silhouette
 * or low-contrast photo is used so 2D vector Pose rendering always succeeds cleanly.
 */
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
  // Hips, Knees, Ankles, Feet
  pts[23] = { x: 0.43, y: 0.51, visibility: 0.98 };
  pts[24] = { x: 0.57, y: 0.51, visibility: 0.98 };
  pts[25] = { x: 0.425, y: 0.71, visibility: 0.96 };
  pts[26] = { x: 0.575, y: 0.71, visibility: 0.96 };
  pts[27] = { x: 0.425, y: 0.89, visibility: 0.95 };
  pts[28] = { x: 0.575, y: 0.89, visibility: 0.95 };
  pts[31] = { x: 0.405, y: 0.93, visibility: 0.9 };
  pts[32] = { x: 0.595, y: 0.93, visibility: 0.9 };
  return pts;
}

function createDemoFullBodyDataUrl(): string {
  const canvas = document.createElement("canvas");
  canvas.width = 540;
  canvas.height = 840;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  // Editorial warm-neutral studio backdrop
  const grad = ctx.createLinearGradient(0, 0, 0, 840);
  grad.addColorStop(0, "#F1F5F9");
  grad.addColorStop(0.75, "#E2E8F0");
  grad.addColorStop(1, "#CBD5E1");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 540, 840);

  // Subtle floor shadow ellipse
  ctx.fillStyle = "rgba(15, 23, 42, 0.10)";
  ctx.beginPath();
  ctx.ellipse(270, 792, 115, 20, 0, 0, Math.PI * 2);
  ctx.fill();

  // Proportional human studio figure silhouette
  const skin = "#DFC8B4";
  const hair = "#1E293B";
  ctx.fillStyle = skin;

  // Neck
  ctx.fillRect(252, 148, 36, 48);
  // Head & Hair
  ctx.beginPath();
  ctx.ellipse(270, 118, 36, 44, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = hair;
  ctx.beginPath();
  ctx.arc(270, 104, 37, Math.PI, 0, false);
  ctx.fill();

  // Arms & Hands
  ctx.strokeStyle = skin;
  ctx.lineWidth = 30;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(210, 206);
  ctx.lineTo(186, 328);
  ctx.lineTo(178, 438);
  ctx.moveTo(330, 206);
  ctx.lineTo(354, 328);
  ctx.lineTo(362, 438);
  ctx.stroke();

  // Base neutral torso & legs (to be dressed by the 5 outfit cards)
  ctx.fillStyle = "#CBD5E1";
  ctx.beginPath();
  ctx.roundRect(204, 192, 132, 240, 24);
  ctx.fill();

  ctx.strokeStyle = skin;
  ctx.lineWidth = 34;
  ctx.beginPath();
  ctx.moveTo(232, 428);
  ctx.lineTo(230, 596);
  ctx.lineTo(230, 752);
  ctx.moveTo(308, 428);
  ctx.lineTo(310, 596);
  ctx.lineTo(310, 752);
  ctx.stroke();

  return canvas.toDataURL("image/png");
}

function renderLookOnPhotoCanvas(
  img: HTMLImageElement,
  landmarks: RawPoseLandmark[],
  look: CuratedLookVariation,
  tbCm: number,
  bbKg: number,
  showLandmarks: boolean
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
  const sh11 = mapped[11];
  const sh12 = mapped[12];
  if (!sh11 || !sh12) return canvas.toDataURL("image/jpeg", 0.9);

  const metrics = calculateBodyProfile(tbCm, bbKg);
  const patternCache = new Map<string, CanvasPattern>();
  const shSpan = Math.hypot(sh12.x - sh11.x, sh12.y - sh11.y);

  const hip23 =
    mapped[23] ?? {
      x: sh11.x * 0.92 + sh12.x * 0.08,
      y: sh11.y + shSpan * 1.42 * metrics.lengthScale,
    };
  const hip24 =
    mapped[24] ?? {
      x: sh12.x * 0.92 + sh11.x * 0.08,
      y: sh12.y + shSpan * 1.42 * metrics.lengthScale,
    };

  const knee25 = mapped[25] ?? { x: hip23.x, y: hip23.y + shSpan * 1.05 };
  const knee26 = mapped[26] ?? { x: hip24.x, y: hip24.y + shSpan * 1.05 };
  const ankle27 = mapped[27] ?? { x: knee25.x, y: knee25.y + shSpan * 0.95 };
  const ankle28 = mapped[28] ?? { x: knee26.x, y: knee26.y + shSpan * 0.95 };

  // 1. Bawahan & Footwear
  if (look.bawahan) {
    drawLayer1Bawahan(
      ctx,
      patternCache,
      look.bawahan,
      hip23,
      hip24,
      knee25,
      knee26,
      ankle27,
      ankle28,
      shSpan,
      metrics
    );
  }
  if (look.alasKaki && mapped[27] && mapped[28]) {
    drawFootwearOverlay(
      ctx,
      look.alasKaki,
      ankle27,
      ankle28,
      mapped[31],
      mapped[32],
      shSpan
    );
  }

  // 2. Atasan & Sleeves
  if (look.atasan) {
    drawLayer2Atasan(
      ctx,
      patternCache,
      look.atasan,
      sh11,
      sh12,
      mapped[13],
      mapped[14],
      mapped[15],
      mapped[16],
      hip23,
      hip24,
      metrics
    );
  }

  // 3. Outer & Accessory
  if (look.outer) {
    drawLayer3Outer(
      ctx,
      patternCache,
      look.outer,
      sh11,
      sh12,
      mapped[13],
      mapped[14],
      mapped[15],
      mapped[16],
      hip23,
      hip24,
      metrics
    );
  }
  if (look.aksesoris) {
    drawLayer3Accessory(ctx, look.aksesoris, mapped, shSpan);
  }

  // Optional AI Pose Landmark Skeleton Overlay
  if (showLandmarks) {
    const pairs: [number, number][] = [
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
      [24, 26],
      [26, 28],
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
      0, 2, 5, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28,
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
  }

  return canvas.toDataURL("image/jpeg", 0.9);
}

export function buildFiveCuratedLooks(
  items: GarmentItem[],
  cuacaAktif: WeatherCondition
): CuratedLookVariation[] {
  const scenarioPrompts = [
    {
      judul: "Smart Casual Kampus & Rapat",
      prompt:
        "Presentasi kuliah pagi, cuaca mendung, gaya smart casual, tanpa belanja",
      preferAccKeyword: "jam",
    },
    {
      judul: "Kasual Streetwear Siang Cerah",
      prompt: "Hangout santai siang terik, gaya kasual streetwear",
      preferAccKeyword: "kacamata",
    },
    {
      judul: "Semi-Formal Layering Rapi",
      prompt: "Rapat kantor di ruangan ber-AC, gaya smart casual",
      preferAccKeyword: "jam",
    },
    {
      judul: "Gaya Outdoor & Sporty",
      prompt: "Jalan santai sore mendung, gaya kasual",
      preferAccKeyword: "topi",
    },
    {
      judul: "Santai Harian Nyaman",
      prompt: "Akhir pekan santai cuaca hujan, gaya kasual",
      preferAccKeyword: "headset",
    },
  ];

  const AccessoriesPool = items.filter((i) => i.kategori === "Aksesoris");
  const ShoesPool = items.filter((i) => i.kategori === "Alas Kaki");
  const TopsPool = items.filter((i) => i.kategori === "Atasan");
  const BottomsPool = items.filter((i) => i.kategori === "Bawahan");
  const OutersPool = items.filter((i) => i.kategori === "Outer");

  const results: CuratedLookVariation[] = [];
  const usedCoreSigs = new Set<string>();

  for (const sc of scenarioPrompts) {
    if (results.length >= 5) break;
    const ctx = parseStylistPrompt(sc.prompt, cuacaAktif);
    const solved = solveOutfits(ctx, items);

    for (const sol of solved.solusi) {
      const matchedAcc =
        AccessoriesPool.find((a) =>
          a.nama.toLowerCase().includes(sc.preferAccKeyword)
        ) ?? sol.aksesoris;

      const sig = `${sol.atasan.id}|${sol.bawahan.id}|${sol.outer?.id ?? "-"}|${
        sol.alasKaki?.id ?? "-"
      }`;
      if (usedCoreSigs.has(sig)) continue;
      usedCoreSigs.add(sig);

      results.push({
        id: `look-${results.length + 1}-${sig}-${matchedAcc?.id ?? "-"}`,
        peringkat: results.length + 1,
        judul: sc.judul,
        skor: sol.skor,
        atasan: sol.atasan,
        bawahan: sol.bawahan,
        outer: sol.outer,
        alasKaki: sol.alasKaki,
        aksesoris: matchedAcc ?? null,
      });
      break;
    }
  }

  // Ensure full 5 distinct variations even if wardrobe is small
  let fallbackIdx = 0;
  while (
    results.length < 5 &&
    TopsPool.length > 0 &&
    BottomsPool.length > 0
  ) {
    const top = TopsPool[fallbackIdx % TopsPool.length];
    const bottom =
      BottomsPool[
        (fallbackIdx + Math.floor(fallbackIdx / 2)) % BottomsPool.length
      ];
    const outer =
      fallbackIdx % 2 === 1 && OutersPool.length > 0
        ? OutersPool[fallbackIdx % OutersPool.length]
        : null;
    const shoe =
      ShoesPool.length > 0 ? ShoesPool[fallbackIdx % ShoesPool.length] : null;
    const acc =
      AccessoriesPool.length > 0
        ? AccessoriesPool[fallbackIdx % AccessoriesPool.length]
        : null;

    const sig = `${top.id}|${bottom.id}|${outer?.id ?? "-"}|${shoe?.id ?? "-"}|${fallbackIdx}`;
    fallbackIdx += 1;
    if (fallbackIdx > 15) break;
    if (usedCoreSigs.has(sig)) continue;
    usedCoreSigs.add(sig);

    results.push({
      id: `look-${results.length + 1}-${sig}-${acc?.id ?? "-"}`,
      peringkat: results.length + 1,
      judul: `Variasi Mix & Match #${results.length + 1}`,
      skor: Math.max(76, 91 - results.length * 3),
      atasan: top,
      bawahan: bottom,
      outer,
      alasKaki: shoe,
      aksesoris: acc,
    });
  }

  return results
    .sort((a, b) => b.skor - a.skor)
    .map((item, idx) => ({ ...item, peringkat: idx + 1 }));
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
  onVectorPreviewsChange,
}: FullBodyPhotoStageProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [analyzingStatus, setAnalyzingStatus] = useState<string>("");
  const [showLandmarks, setShowLandmarks] = useState<boolean>(false);
  const [renderedCards, setRenderedCards] = useState<Record<string, string>>(
    {}
  );

  // Build 5 diverse top-scoring outfit looks from the user's wardrobe
  const computedLooks = useMemo(
    () => buildFiveCuratedLooks(items, cuacaAktif),
    [items, cuacaAktif]
  );
  const fiveCuratedLooks = curatedLooks ?? computedLooks;

  // Re-render all 5 instant 0s MediaPipe vector previews whenever photoSession, wardrobe looks, TB/BB, or landmark toggle changes
  useEffect(() => {
    if (!photoSession) return;

    let cancelled = false;
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (cancelled) return;
      const nextMap: Record<string, string> = {};
      for (const look of fiveCuratedLooks) {
        nextMap[look.id] = renderLookOnPhotoCanvas(
          img,
          photoSession.overlayLandmarks,
          look,
          tbCm,
          bbKg,
          showLandmarks
        );
      }
      setRenderedCards(nextMap);
      onVectorPreviewsChange?.(nextMap);
    };
    img.src = photoSession.preprocessed.dataUrl;

    return () => {
      cancelled = true;
    };
  }, [photoSession, fiveCuratedLooks, tbCm, bbKg, showLandmarks, onVectorPreviewsChange]);

  const runPreprocessAndPoseDetection = async (
    source: File | string,
    isDemoSilhouette = false
  ) => {
    setIsAnalyzing(true);
    setAnalyzingStatus(
      "Mengoptimalkan foto (maks 768px JPEG) & mendeteksi pose MediaPipe..."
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

      const overlayLandmarks = hasAccuratePose && detectedRawLandmarks
        ? detectedRawLandmarks
        : buildFallbackProportionalLandmarks();

      const poseNote = hasAccuratePose
        ? "MediaPipe PoseLandmarker mendeteksi titik sendi tubuh secara akurat — 5 pilihan look siap dibandingkan!"
        : isDemoSilhouette
          ? "Siluet studio full-body dimuat — menampilkan 5 variasi outfit siap diuji dengan Overlay Vektor maupun Gemini AI."
          : "Titik pose memakai penyelarasan proporsional otomatis. Unggah foto berdiri menghadap depan untuk presisi sendi paling optimal.";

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

  const handleUseDemoSilhouette = () => {
    const demoUrl = createDemoFullBodyDataUrl();
    if (demoUrl) {
      void runPreprocessAndPoseDetection(demoUrl, true);
    }
  };

  const handleDownloadImage = (
    look: CuratedLookVariation,
    activeUrl: string | undefined,
    isAiMode: boolean
  ) => {
    if (!activeUrl) return;
    const ext = activeUrl.startsWith("data:image/png")
      ? "png"
      : activeUrl.startsWith("data:image/webp")
        ? "webp"
        : "jpg";
    const modeSlug = isAiMode ? "realistis-ai" : "overlay-vektor";
    const link = document.createElement("a");
    if (!activeUrl.startsWith("data:")) {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
    link.download = `wearwise-${modeSlug}-look-${look.peringkat}-skor-${look.skor}.${ext}`;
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
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#0F5132]/10 text-[#0F5132] text-[11px] font-bold">
                <Sparkles className="w-3 h-3 text-[#10B981]" />
                AI Full-Body Try-On • 5 Pilihan Look + Gemini Photorealistic
              </span>

              {photoSession?.preprocessed.wasEnhanced && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-semibold">
                  ✨ Pencahayaan &amp; ketajaman foto dioptimalkan otomatis
                </span>
              )}
            </div>
            <h3 className="text-sm sm:text-base font-bold text-[#0F172A]">
              Unggah Foto Full-Body untuk Membandingkan 5 Kombinasi Terbaik
            </h3>
            <p className="text-xs text-slate-500">
              Bandingkan instan 5 pratinjau Overlay Vektor (0 detik), lalu render hasil fotorealistis berpresisi tinggi dengan Gemini AI pada look pilihan Anda.
            </p>
          </div>

          <div className="flex flex-col items-start sm:items-end gap-2 shrink-0">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isAnalyzing}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                  photoSession
                    ? "bg-[#F8FAFC] hover:bg-slate-100 border border-[#E2E8F0] text-[#0F172A]"
                    : "bg-[#0F5132] hover:bg-[#0c4128] text-white shadow-xs"
                }`}
              >
                <ImageUp
                  className={`w-4 h-4 ${
                    photoSession ? "text-[#0F5132]" : "text-[#10B981]"
                  }`}
                />
                <span>
                  {photoSession
                    ? "Ganti Foto Full-Body"
                    : "Unggah Foto Full-Body"}
                </span>
              </button>

              {onGenerateAllLooks && (
                <button
                  type="button"
                  onClick={onGenerateAllLooks}
                  disabled={
                    !photoSession ||
                    isAnalyzing ||
                    Boolean(batchProgress?.isRunning)
                  }
                  title={
                    !photoSession
                      ? "Unggah foto full-body terlebih dahulu untuk merender semua 5 Look"
                      : "Render berurutan kelima Look secara otomatis (aman untuk kuota ZeroGPU)"
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#0F5132] to-[#059669] hover:from-[#0c4128] hover:to-[#0F5132] disabled:opacity-55 disabled:cursor-not-allowed text-white text-xs font-bold shadow-xs transition-all cursor-pointer"
                >
                  {batchProgress?.isRunning ? (
                    <>
                      <Loader2 className="w-4 h-4 text-[#A7F3D0] animate-spin shrink-0" />
                      <span>
                        Merender AI: {batchProgress.completed}/
                        {batchProgress.total} Look Selesai...
                      </span>
                    </>
                  ) : (
                    <span>✨ Generate Semua 5 Look Sekaligus</span>
                  )}
                </button>
              )}

              {!photoSession && (
                <button
                  type="button"
                  onClick={handleUseDemoSilhouette}
                  disabled={isAnalyzing}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#F8FAFC] hover:bg-slate-100 border border-[#E2E8F0] text-xs font-semibold text-[#0F172A] transition-colors cursor-pointer"
                >
                  <Wand2 className="w-3.5 h-3.5 text-[#0F5132]" />
                  <span>Coba Siluet Demo</span>
                </button>
              )}
            </div>

            {onAutoRenderOnUploadChange && (
              <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-600 hover:text-[#0F172A] select-none cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(autoRenderOnUpload)}
                  onChange={(e) =>
                    onAutoRenderOnUploadChange(e.target.checked)
                  }
                  className="w-3.5 h-3.5 rounded border-slate-300 accent-[#0F5132] cursor-pointer"
                />
                <span>Otomatis render 5 Look saat foto diunggah</span>
              </label>
            )}
          </div>
        </div>

        {/* Body Profile Sizing Bar for Tailored Virtual Try-On */}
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
            Menyusun 5 variasi outfit dengan skor kecocokan tertinggi dari lemari Anda...
          </p>
        </div>
      )}

      {/* Initial Empty Prompt Before Photo Upload */}
      {!isAnalyzing && !photoSession && (
        <div
          onClick={() => fileInputRef.current?.click()}
          className="rounded-3xl border-2 border-dashed border-[#0F5132]/30 bg-white hover:bg-[#0F5132]/[0.02] p-10 text-center space-y-3 cursor-pointer transition-colors"
        >
          <div className="w-14 h-14 rounded-2xl bg-[#0F5132]/10 text-[#0F5132] flex items-center justify-center mx-auto">
            <ImageUp className="w-7 h-7" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <p className="text-sm sm:text-base font-bold text-[#0F172A]">
              Ketuk di sini untuk memilih foto berdiri menghadap depan (Full-Body)
            </p>
            <p className="text-xs text-slate-500 leading-relaxed">
              Foto dioptimalkan otomatis di browser Anda untuk menyajikan 5 kartu rekomendasi outfit instan serta opsi Render Foto Realistis dengan Gemini AI.
            </p>
          </div>
        </div>
      )}

      {/* 5 FITTED OUTFIT VARIATION CARDS GALLERY */}
      {!isAnalyzing && photoSession && (
        <div className="space-y-4">
          {/* Pose Status & Enhancement Banner Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs font-semibold text-[#0F5132] flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
                <span>{photoSession.poseNote}</span>
              </p>
            </div>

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
                {showLandmarks ? "Sembunyikan Titik AI" : "Tampilkan Titik AI"}
              </span>
            </button>
          </div>

          {/* Friendly Indonesian Info if Fallback Landmarks Active */}
          {!photoSession.poseValidation.isValid && (
            <div
              role="status"
              className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-900"
            >
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-bold">
                  Catatan Penyelarasan Pose (MediaPipe)
                </p>
                <p className="leading-relaxed">
                  {photoSession.isDemoSilhouette
                    ? "Anda sedang menggunakan Siluet Studio Demo dengan titik sendi proporsional. Anda tetap dapat mencoba tombol \"✨ Render Foto Realistis (Gemini AI)\" atau mengunggah foto berdiri asli."
                    : "Sebagian titik sendi kurang terlihat jelas sehingga sistem menyelaraskan pakaian menggunakan proporsi tubuh otomatis. Gunakan foto seluruh badan menghadap depan untuk akurasi maksimal."}
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 items-stretch">
            {fiveCuratedLooks.map((look) => {
              const cacheKey = buildTryOnCacheKey(
                photoSession.preprocessed.photoKey,
                look.id
              );
              const cachedAiResult = geminiTryOnCache[cacheKey];
              const cachedAiImageUrl = cachedAiResult?.compositeImageUrl;
              const isGenerating = Boolean(loadingTryOnMap[cacheKey]);
              const queuePosition = queuedTryOnMap?.[cacheKey] ?? 0;
              const isQueued = !isGenerating && queuePosition > 0;
              const cardError = tryOnErrorMap[cacheKey];
              const vectorPreviewSrc = renderedCards[look.id];
              const isFallbackResult = Boolean(
                cachedAiResult &&
                  (cachedAiResult.isFallback ||
                    cachedAiResult.tryOnSource === "canvas-fallback")
              );
              const canRetryRender =
                !isGenerating &&
                !isQueued &&
                (Boolean(cardError) || isFallbackResult);

              const activeCompareMode: TryOnCompareViewMode = cachedAiImageUrl
                ? (cardCompareModes[cacheKey] ?? "ai")
                : "vector";
              const isShowingAi =
                Boolean(cachedAiImageUrl) && activeCompareMode === "ai";
              const displayedImageSrc = isShowingAi
                ? cachedAiImageUrl
                : vectorPreviewSrc;
              const canOpenBeforeAfter =
                isShowingAi &&
                Boolean(cachedAiImageUrl) &&
                !isGenerating &&
                !isQueued &&
                Boolean(onOpenLightbox);

              const isTop1 = look.peringkat === 1;
              const wornNames = [
                look.atasan?.nama,
                look.bawahan?.nama,
                look.outer?.nama,
                look.alasKaki?.nama,
                look.aksesoris?.nama,
              ].filter(Boolean);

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
                    className={`px-3.5 py-2.5 border-b border-[#E2E8F0] flex items-center justify-between gap-2 ${
                      isTop1 ? "bg-[#F59E0B]/10" : "bg-[#F8FAFC]"
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${
                          isTop1
                            ? "bg-[#F59E0B] text-white"
                            : "bg-white border border-[#E2E8F0] text-slate-700"
                        }`}
                      >
                        {isTop1 && <Award className="w-3 h-3" />}
                        Look #{look.peringkat}
                      </span>

                      {cachedAiResult && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#ECFDF5] border border-[#10B981]/30 text-[10px] font-bold text-[#0F5132]">
                          <Sparkles className="w-2.5 h-2.5 text-[#10B981]" />
                          Fit {cachedAiResult.fitScore}%
                        </span>
                      )}
                    </div>

                    <span className="px-2.5 py-0.5 rounded-lg bg-[#0F5132] text-white text-xs font-extrabold">
                      Skor S: {look.skor}/100
                    </span>
                  </div>

                  {/* Quick Comparison Toggle once AI Composite is Generated */}
                  {cachedAiResult && (
                    <div className="px-3 py-2 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between gap-2">
                      <div className="inline-flex flex-1 items-center p-0.5 rounded-xl bg-white border border-[#E2E8F0]">
                        <button
                          type="button"
                          onClick={() =>
                            onChangeCardCompareMode(cacheKey, "ai")
                          }
                          className={`flex-1 inline-flex items-center justify-center gap-1 py-1 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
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
                            onChangeCardCompareMode(cacheKey, "vector")
                          }
                          className={`flex-1 inline-flex items-center justify-center gap-1 py-1 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                            !isShowingAi
                              ? "bg-[#0F5132] text-white shadow-2xs"
                              : "text-slate-600 hover:text-[#0F172A]"
                          }`}
                        >
                          <Layers className="w-3 h-3" />
                          <span>Overlay Vektor</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Fitted Full-Body Image Preview */}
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
                    className={`group relative h-76 bg-slate-100 flex items-center justify-center overflow-hidden border-b border-[#E2E8F0] ${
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
                      <span className="text-xs text-slate-400">
                        Menyiapkan pratinjau...
                      </span>
                    )}

                    {/* Ambient Lighting Tag on AI Composite */}
                    {isShowingAi &&
                      cachedAiResult &&
                      !isGenerating &&
                      !isQueued && (
                        <span className="pointer-events-none absolute top-2.5 left-2.5 max-w-[68%] truncate inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-900/75 backdrop-blur-xs text-white text-[10px] font-semibold shadow-2xs">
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

                    {/* Queue Waiting Overlay for Sequential Batch Rendering */}
                    {isQueued && (
                      <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-[1.5px] flex flex-col items-center justify-center p-4 text-center gap-2 text-white">
                        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-900/85 border border-white/20 text-xs font-bold shadow-sm">
                          <Clock className="w-3.5 h-3.5 text-[#F59E0B] animate-pulse shrink-0" />
                          <span>Antrean Render AI #{queuePosition}</span>
                        </div>
                        <p className="text-[11px] text-slate-100 leading-snug max-w-[14rem]">
                          Menunggu giliran GPU berurutan (1-per-1) agar tidak ditolak kuota paralel Hugging Face...
                        </p>
                      </div>
                    )}

                    {/* Loading Overlay while Hugging Face VTON & Gemini AI Render */}
                    {isGenerating && (
                      <div className="absolute inset-0 bg-slate-900/55 backdrop-blur-[2px] flex flex-col items-center justify-center p-4 text-center gap-2.5 text-white">
                        <Loader2 className="w-7 h-7 text-[#10B981] animate-spin" />
                        <p className="text-xs font-bold">
                          Merender Foto Try-On Realistis (Hugging Face + Gemini AI)...
                        </p>
                        <p className="text-[11px] text-slate-200 leading-snug max-w-[14rem]">
                          Menyatukan lapisan outfit ukuran {recommendedSize} ke foto Anda...
                        </p>
                      </div>
                    )}

                    {/* Download Button */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDownloadImage(look, displayedImageSrc, isShowingAi);
                      }}
                      disabled={!displayedImageSrc || isGenerating || isQueued}
                      title={
                        isShowingAi
                          ? "Unduh Foto Realistis AI"
                          : "Unduh gambar Overlay Vektor"
                      }
                      className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/95 hover:bg-white disabled:opacity-50 border border-[#E2E8F0] text-[#0F172A] text-[11px] font-bold shadow-xs cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-[#0F5132]" />
                      <span>{isShowingAi ? "Unduh AI" : "Unduh"}</span>
                    </button>
                  </div>

                  {/* Card Footer Details, Audit AI Stylist Badge & Actions */}
                  <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                    <div className="space-y-2.5">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-xs sm:text-sm font-bold text-[#0F172A] truncate">
                            {look.judul}
                          </h4>
                          <span className="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#F8FAFC] border border-[#E2E8F0] text-slate-600">
                            Size {recommendedSize}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 line-clamp-2 leading-snug">
                          {wornNames.join(" • ")}
                        </p>
                      </div>

                      {/* Sleek Audit AI Stylist Verdict Badge */}
                      {cachedAiResult && (
                        <div className="rounded-xl bg-gradient-to-br from-[#ECFDF5] via-[#F8FAFC] to-white border border-[#10B981]/35 p-2.5 space-y-1.5 shadow-2xs">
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
                            <p
                              className={`text-[10px] leading-snug rounded-lg px-2 py-1 ${
                                cachedAiResult.generatedImageUrl
                                  ? "bg-[#0F5132]/5 text-[#0F5132]"
                                  : "bg-amber-50 text-amber-800"
                              }`}
                            >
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

                    {cardError && (
                      <div
                        role="alert"
                        className="rounded-xl bg-rose-50 border border-rose-200 px-2.5 py-2 text-[11px] text-rose-800 leading-snug flex items-start gap-1.5"
                      >
                        <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                        <span className="min-w-0 break-words font-medium">
                          {cardError}
                        </span>
                      </div>
                    )}

                    <div className="mt-auto space-y-2">
                      {!cachedAiResult ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isGenerating || isQueued}
                            onClick={() => onRenderGeminiLook(look)}
                            className="flex-1 py-2 px-3 rounded-xl bg-gradient-to-r from-[#0F5132] to-[#116943] hover:from-[#0c4128] hover:to-[#0F5132] disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs font-bold shadow-2xs transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            {isGenerating ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                                <span>Memproses Foto Realistis AI...</span>
                              </>
                            ) : isQueued ? (
                              <>
                                <Clock className="w-3.5 h-3.5 text-[#A7F3D0] shrink-0" />
                                <span>Dalam Antrean AI (#{queuePosition})...</span>
                              </>
                            ) : (
                              <span>✨ Render Foto Realistis (AI Try-On)</span>
                            )}
                          </button>

                          {canRetryRender && (
                            <button
                              type="button"
                              onClick={() =>
                                onRenderGeminiLook(look, { forceRetry: true })
                              }
                              title="Coba ulang render AI untuk Look ini"
                              className="shrink-0 py-2 px-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 text-xs font-bold transition-colors cursor-pointer"
                            >
                              🔄 Ulangi Render
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isGenerating || isQueued}
                            onClick={() =>
                              handleDownloadImage(look, cachedAiImageUrl, true)
                            }
                            className="flex-1 py-2 px-3 rounded-xl bg-[#ECFDF5] hover:bg-[#10B981]/20 disabled:opacity-60 border border-[#10B981]/40 text-[#0F5132] text-xs font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            {isGenerating ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                                <span>Merender Ulang AI...</span>
                              </>
                            ) : isQueued ? (
                              <>
                                <Clock className="w-3.5 h-3.5 shrink-0" />
                                <span>Antrean #{queuePosition}...</span>
                              </>
                            ) : (
                              <>
                                <Download className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">
                                  Unduh Hasil AI
                                </span>
                              </>
                            )}
                          </button>

                          {canRetryRender && (
                            <button
                              type="button"
                              onClick={() =>
                                onRenderGeminiLook(look, { forceRetry: true })
                              }
                              title="Coba ulang render AI penuh di GPU Hugging Face"
                              className="shrink-0 py-2 px-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 text-xs font-bold transition-colors cursor-pointer"
                            >
                              🔄 Ulangi Render
                            </button>
                          )}
                        </div>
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
                        className="w-full py-2 px-3 rounded-xl bg-[#F8FAFC] hover:bg-slate-100 border border-[#E2E8F0] text-[#0F172A] text-xs font-bold transition-colors cursor-pointer"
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
