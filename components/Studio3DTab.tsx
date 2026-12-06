"use client";

import React, {
  Component,
  useState,
  useMemo,
  useCallback,
  useRef,
  useEffect,
} from "react";
import dynamic from "next/dynamic";
import {
  Box,
  LayoutGrid,
  Camera,
  ImageUp,
  RotateCcw,
  Sun,
  Sparkles,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  ShieldCheck,
  ArrowLeft,
  Play,
  Pause,
  SkipForward,
  AlertTriangle,
  Download,
  X,
  Maximize2,
  Columns2,
  SlidersHorizontal,
  Loader2,
} from "lucide-react";
import GarmentIllustration from "@/components/GarmentIllustration";
import type {
  AvatarOutfitProps,
  AvatarPosture,
  AvatarSilhouette,
  StudioLightingMode,
} from "@/components/Avatar3DScene";
import type { ARMirrorStageProps } from "@/components/ARMirrorStage";
import {
  buildTwoCuratedLooks,
  type FullBodyPhotoStageProps,
  type FullBodyPhotoSession,
  type CuratedLookVariation,
  type TryOnCompareViewMode,
  type GeminiTryOnAuditResult,
  type RawPoseLandmark,
  type BatchRenderProgress,
} from "@/components/FullBodyPhotoStage";
import type {
  GeminiStylingAnalysis,
  GeminiTryOnResponsePayload,
  VirtualTryOnSource,
} from "@/app/api/gemini-tryon/route";
import { buildTryOnCacheKey } from "@/utils/imagePreprocess";
import {
  drawFootwearOverlay,
  drawLayer3Accessory,
  isLightHex,
  type Point2D,
} from "@/lib/poseOutfitOverlay";
import {
  useWardrobe,
  FORMALITY_LABELS,
  getColorNameFromHex,
  isItemWeatherCompatible,
  type GarmentCategory,
  type GarmentItem,
} from "@/context/WardrobeContext";
import { parseStylistPrompt, solveOutfits } from "@/lib/stylistEngine";
import { calculateBodyProfile } from "@/lib/bodyProfile";
import { getGarmentPhotoUrl } from "@/lib/garmentPhotos";

const Avatar3DScene = dynamic<AvatarOutfitProps>(
  () => import("@/components/Avatar3DScene"),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-full flex flex-col items-center justify-center gap-3 bg-[#E5E7EB] text-slate-600 p-6 text-center">
        <div className="w-10 h-10 rounded-2xl bg-[#0F5132]/10 text-[#0F5132] flex items-center justify-center animate-pulse">
          <Box className="w-5 h-5" />
        </div>
        <p className="text-xs sm:text-sm font-semibold text-[#0F172A]">
          Memuat Panggung Manekin 3D...
        </p>
      </div>
    ),
  }
);

const ARMirrorStage = dynamic<ARMirrorStageProps>(
  () => import("@/components/ARMirrorStage"),
  {
    ssr: false,
    loading: () => (
      <div className="h-[460px] sm:h-[540px] w-full flex flex-col items-center justify-center gap-3 bg-[#F8FAFC] text-slate-600 p-6 text-center">
        <div className="w-10 h-10 rounded-2xl bg-[#0F5132]/10 text-[#0F5132] flex items-center justify-center animate-pulse">
          <Camera className="w-5 h-5" />
        </div>
        <p className="text-xs sm:text-sm font-semibold text-[#0F172A]">
          Menyiapkan Modul AR Mirror...
        </p>
      </div>
    ),
  }
);

const FullBodyPhotoStage = dynamic<FullBodyPhotoStageProps>(
  () => import("@/components/FullBodyPhotoStage"),
  {
    ssr: false,
    loading: () => (
      <div className="h-[460px] flex flex-col items-center justify-center gap-3 bg-[#F8FAFC] text-slate-600 p-6 text-center">
        <div className="w-10 h-10 rounded-2xl bg-[#0F5132]/10 text-[#0F5132] flex items-center justify-center animate-pulse">
          <ImageUp className="w-5 h-5" />
        </div>
        <p className="text-xs sm:text-sm font-semibold text-[#0F172A]">
          Menyiapkan Studio Foto Full-Body...
        </p>
      </div>
    ),
  }
);

interface WebGLBoundaryProps {
  onFallback2D: () => void;
  children: React.ReactNode;
}

interface WebGLBoundaryState {
  hasError: boolean;
}

class WebGLErrorBoundary extends Component<
  WebGLBoundaryProps,
  WebGLBoundaryState
> {
  constructor(props: WebGLBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): WebGLBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="w-full h-full flex flex-col items-center justify-center gap-3 p-6 text-center bg-[#F8FAFC]">
          <p className="text-sm font-bold text-[#0F172A]">
            Perangkat ini membatasi akselerasi WebGL 3D
          </p>
          <p className="text-xs text-slate-600 max-w-xs">
            Silakan gunakan mode Kolase 2D untuk memeriksa susunan vektor pakaian secara lengkap.
          </p>
          <button
            type="button"
            onClick={this.props.onFallback2D}
            className="px-4 py-2 rounded-xl bg-[#0F5132] text-white text-xs font-bold cursor-pointer"
          >
            Beralih ke Mode Kolase 2D
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const SLOT_ORDER: {
  kategori: GarmentCategory;
  wajib: boolean;
  deskripsi: string;
}[] = [
  { kategori: "Atasan", wajib: true, deskripsi: "Kemeja / Kaos Utama" },
  { kategori: "Bawahan", wajib: true, deskripsi: "Celana / Bawahan" },
  { kategori: "Outer", wajib: false, deskripsi: "Lapisan Luar (Opsional)" },
  { kategori: "Alas Kaki", wajib: false, deskripsi: "Sepatu / Sneakers" },
  { kategori: "Aksesoris", wajib: false, deskripsi: "Pelengkap (Opsional)" },
];

interface ResolvedLightingAndDrape {
  tintR: number;
  tintG: number;
  tintB: number;
  tintAlpha: number;
  lightDirX: number;
  aoAlpha: number;
  contactAlpha: number;
  shadowBlur: number;
  exposureScale: number;
  drapeEase: number;
  foldCount: number;
}

function clampChannel(val: number): number {
  return Math.min(255, Math.max(0, Math.round(val)));
}

function parseHexRgb(hex: string): { r: number; g: number; b: number } {
  const clean = (hex || "#64748B").replace("#", "").trim();
  if (clean.length !== 6) return { r: 100, g: 116, b: 139 };
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
    return { r: 100, g: 116, b: 139 };
  }
  return { r, g, b };
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Gagal memuat gambar komposit."));
    img.src = src;
  });
}

async function loadOptionalGarmentImage(
  item: GarmentItem | null
): Promise<HTMLImageElement | null> {
  if (!item?.fotoUrl || !item.gunakanFotoAsli) return null;
  try {
    return await loadHtmlImage(item.fotoUrl);
  } catch {
    return null;
  }
}

function sampleSceneAmbient(
  ctx: CanvasRenderingContext2D,
  cw: number,
  ch: number
): { avgLum: number; warmthDelta: number } {
  try {
    const sx = Math.max(0, Math.floor(cw * 0.2));
    const sy = Math.max(0, Math.floor(ch * 0.12));
    const sw = Math.max(1, Math.floor(cw * 0.6));
    const sh = Math.max(1, Math.floor(ch * 0.55));
    const data = ctx.getImageData(sx, sy, sw, sh).data;
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let count = 0;
    const stride = 16;
    for (let i = 0; i < data.length; i += 4 * stride) {
      rSum += data[i];
      gSum += data[i + 1];
      bSum += data[i + 2];
      count += 1;
    }
    if (count === 0) return { avgLum: 145, warmthDelta: 0 };
    const rAvg = rSum / count;
    const gAvg = gSum / count;
    const bAvg = bSum / count;
    const avgLum = 0.299 * rAvg + 0.587 * gAvg + 0.114 * bAvg;
    return { avgLum, warmthDelta: rAvg - bAvg };
  } catch {
    return { avgLum: 145, warmthDelta: 0 };
  }
}

function resolveLightingAndDrapeProfile(
  lightingFilter: string,
  fabricDrapeNote: string,
  sceneLum: number,
  warmthDelta: number
): ResolvedLightingAndDrape {
  const lf = lightingFilter.toLowerCase();
  const fd = fabricDrapeNote.toLowerCase();

  let tintR = 244;
  let tintG = 246;
  let tintB = 248;
  let tintAlpha = 0.1;
  let lightDirX = -0.26;
  let aoAlpha = 0.24;
  let contactAlpha = 0.3;
  let shadowBlur = 17;

  if (
    lf.includes("hangat") ||
    lf.includes("emas") ||
    lf.includes("keemasan") ||
    lf.includes("sore") ||
    lf.includes("kuning") ||
    lf.includes("lampu") ||
    warmthDelta > 18
  ) {
    tintR = 253;
    tintG = 224;
    tintB = 175;
    tintAlpha = 0.14;
    lightDirX = -0.34;
    aoAlpha = 0.26;
    contactAlpha = 0.32;
    shadowBlur = 18;
  } else if (
    lf.includes("sejuk") ||
    lf.includes("dingin") ||
    lf.includes("mendung") ||
    lf.includes("biru") ||
    lf.includes("ac") ||
    lf.includes("neon") ||
    warmthDelta < -14
  ) {
    tintR = 196;
    tintG = 225;
    tintB = 254;
    tintAlpha = 0.12;
    lightDirX = 0.24;
    aoAlpha = 0.23;
    contactAlpha = 0.28;
    shadowBlur = 16;
  } else if (
    lf.includes("terang") ||
    lf.includes("cerah") ||
    lf.includes("studio") ||
    lf.includes("siang") ||
    lf.includes("matahari")
  ) {
    tintR = 255;
    tintG = 251;
    tintB = 242;
    tintAlpha = 0.1;
    lightDirX = -0.3;
    aoAlpha = 0.28;
    contactAlpha = 0.34;
    shadowBlur = 14;
  } else if (
    lf.includes("redup") ||
    lf.includes("lembut") ||
    lf.includes("remang") ||
    lf.includes("gelap")
  ) {
    tintR = 214;
    tintG = 222;
    tintB = 235;
    tintAlpha = 0.13;
    lightDirX = -0.16;
    aoAlpha = 0.3;
    contactAlpha = 0.34;
    shadowBlur = 22;
  }

  const exposureScale = Math.min(
    1.1,
    Math.max(0.86, 0.92 + ((sceneLum - 128) / 255) * 0.24)
  );

  const isRelaxedDrape =
    fd.includes("longgar") ||
    fd.includes("rileks") ||
    fd.includes("oversized") ||
    fd.includes("jatuh") ||
    fd.includes("lembut") ||
    fd.includes("santai");
  const isStructuredDrape =
    fd.includes("tegas") ||
    fd.includes("terstruktur") ||
    fd.includes("rapi") ||
    fd.includes("slim") ||
    fd.includes("fit");

  const drapeEase = isRelaxedDrape ? 1.04 : isStructuredDrape ? 0.99 : 1.015;
  const foldCount = isRelaxedDrape ? 5 : isStructuredDrape ? 3 : 4;

  return {
    tintR,
    tintG,
    tintB,
    tintAlpha,
    lightDirX,
    aoAlpha,
    contactAlpha,
    shadowBlur,
    exposureScale,
    drapeEase,
    foldCount,
  };
}

function buildWovenGarmentTexture(
  item: GarmentItem,
  profile: ResolvedLightingAndDrape,
  garmentPhoto: HTMLImageElement | null
): HTMLCanvasElement {
  const tw = 256;
  const th = 320;
  const tex = document.createElement("canvas");
  tex.width = tw;
  tex.height = th;
  const tctx = tex.getContext("2d");
  if (!tctx) return tex;

  const rgb = parseHexRgb(item.warnaHex);
  const baseR = clampChannel(rgb.r * profile.exposureScale);
  const baseG = clampChannel(rgb.g * profile.exposureScale);
  const baseB = clampChannel(rgb.b * profile.exposureScale);
  const light = isLightHex(item.warnaHex);

  tctx.fillStyle = `rgb(${baseR}, ${baseG}, ${baseB})`;
  tctx.fillRect(0, 0, tw, th);

  if (garmentPhoto) {
    tctx.save();
    tctx.globalAlpha = 0.92;
    tctx.drawImage(garmentPhoto, 0, 0, tw, th);
    tctx.restore();
  } else {
    // Subtle woven textile micro-fibers
    tctx.fillStyle = light
      ? "rgba(15, 23, 42, 0.028)"
      : "rgba(255, 255, 255, 0.032)";
    for (let y = 0; y < th; y += 3) {
      tctx.fillRect(0, y, tw, 1);
    }
    for (let x = 0; x < tw; x += 4) {
      tctx.fillRect(x, 0, 1, th);
    }

    // Authentic woven patterns without cartoon borders
    if (item.motif === "Garis") {
      const primaryStripe = light
        ? "rgba(15, 23, 42, 0.22)"
        : "rgba(248, 250, 252, 0.25)";
      const accentStripe = light
        ? "rgba(15, 81, 50, 0.15)"
        : "rgba(245, 158, 11, 0.2)";
      for (let x = 8; x < tw; x += 26) {
        tctx.fillStyle = primaryStripe;
        tctx.fillRect(x, 0, 5, th);
        tctx.fillStyle = accentStripe;
        tctx.fillRect(x + 12, 0, 2, th);
      }
    } else if (item.motif === "Kotak-kotak") {
      const checkShade = light
        ? "rgba(15, 23, 42, 0.06)"
        : "rgba(255, 255, 255, 0.06)";
      const lineMain = light
        ? "rgba(15, 23, 42, 0.2)"
        : "rgba(248, 250, 252, 0.22)";
      const lineSub = light
        ? "rgba(15, 81, 50, 0.16)"
        : "rgba(245, 158, 11, 0.18)";
      const cell = 36;
      for (let y = 0; y < th; y += cell) {
        for (let x = 0; x < tw; x += cell) {
          if (((x / cell + y / cell) & 1) === 0) {
            tctx.fillStyle = checkShade;
            tctx.fillRect(x, y, cell / 2, cell / 2);
          }
        }
      }
      tctx.fillStyle = lineMain;
      for (let x = 10; x < tw; x += cell) tctx.fillRect(x, 0, 4, th);
      for (let y = 10; y < th; y += cell) tctx.fillRect(0, y, tw, 4);
      tctx.fillStyle = lineSub;
      for (let x = 26; x < tw; x += cell) tctx.fillRect(x, 0, 2, th);
      for (let y = 26; y < th; y += cell) tctx.fillRect(0, y, tw, 2);
    }
  }

  // 3D cylindrical volume shading across garment width
  const litPeak = profile.lightDirX <= 0 ? 0.32 : 0.68;
  const cylGrad = tctx.createLinearGradient(0, 0, tw, 0);
  cylGrad.addColorStop(0, "rgba(15, 23, 42, 0.24)");
  cylGrad.addColorStop(
    Math.max(0.08, litPeak - 0.16),
    light ? "rgba(255, 255, 255, 0.28)" : "rgba(255, 255, 255, 0.16)"
  );
  cylGrad.addColorStop(litPeak, "rgba(255, 255, 255, 0.08)");
  cylGrad.addColorStop(
    Math.min(0.92, litPeak + 0.26),
    "rgba(15, 23, 42, 0.14)"
  );
  cylGrad.addColorStop(1, "rgba(15, 23, 42, 0.28)");
  tctx.fillStyle = cylGrad;
  tctx.fillRect(0, 0, tw, th);

  // Realistic vertical fabric drape folds guided by Gemini fabricDrapeNote
  const folds = profile.foldCount;
  for (let k = 1; k <= folds; k += 1) {
    const fx = (tw / (folds + 1)) * k;
    const foldW = tw / (folds * 1.9);
    const fGrad = tctx.createLinearGradient(fx - foldW, 0, fx + foldW, 0);
    fGrad.addColorStop(0, "rgba(0, 0, 0, 0)");
    fGrad.addColorStop(
      0.38,
      light ? "rgba(255, 255, 255, 0.18)" : "rgba(255, 255, 255, 0.09)"
    );
    fGrad.addColorStop(0.68, "rgba(15, 23, 42, 0.13)");
    fGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
    tctx.fillStyle = fGrad;
    tctx.fillRect(fx - foldW, th * 0.12, foldW * 2, th * 0.88);
  }

  // Subtle top-to-hem gravity ambient falloff
  const vertGrad = tctx.createLinearGradient(0, 0, 0, th);
  vertGrad.addColorStop(0, "rgba(255, 255, 255, 0.07)");
  vertGrad.addColorStop(0.75, "rgba(0, 0, 0, 0)");
  vertGrad.addColorStop(1, "rgba(15, 23, 42, 0.14)");
  tctx.fillStyle = vertGrad;
  tctx.fillRect(0, 0, tw, th);

  return tex;
}

function drawAffineTriangle(
  ctx: CanvasRenderingContext2D,
  tex: HTMLCanvasElement,
  sx0: number,
  sy0: number,
  sx1: number,
  sy1: number,
  sx2: number,
  sy2: number,
  dx0: number,
  dy0: number,
  dx1: number,
  dy1: number,
  dx2: number,
  dy2: number
) {
  const du1 = sx1 - sx0;
  const dv1 = sy1 - sy0;
  const du2 = sx2 - sx0;
  const dv2 = sy2 - sy0;
  const det = du1 * dv2 - du2 * dv1;
  if (Math.abs(det) < 1e-4) return;

  const dxA = dx1 - dx0;
  const dyA = dy1 - dy0;
  const dxB = dx2 - dx0;
  const dyB = dy2 - dy0;

  const a = (dxA * dv2 - dxB * dv1) / det;
  const b = (dyA * dv2 - dyB * dv1) / det;
  const c = (du1 * dxB - du2 * dxA) / det;
  const d = (du1 * dyB - du2 * dyA) / det;
  const e = dx0 - a * sx0 - c * sy0;
  const f = dy0 - b * sx0 - d * sy0;

  const cx = (dx0 + dx1 + dx2) / 3;
  const cy = (dy0 + dy1 + dy2) / 3;
  const expand = (px: number, py: number): Point2D => {
    const vx = px - cx;
    const vy = py - cy;
    const len = Math.hypot(vx, vy);
    if (len < 1e-3) return { x: px, y: py };
    return { x: px + (vx / len) * 0.7, y: py + (vy / len) * 0.7 };
  };
  const p0 = expand(dx0, dy0);
  const p1 = expand(dx1, dy1);
  const p2 = expand(dx2, dy2);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.lineTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.closePath();
  ctx.clip();
  ctx.transform(a, b, c, d, e, f);
  ctx.drawImage(tex, 0, 0);
  ctx.restore();
}

function bilerpQuad(
  tl: Point2D,
  tr: Point2D,
  br: Point2D,
  bl: Point2D,
  u: number,
  v: number
): Point2D {
  const topX = tl.x + (tr.x - tl.x) * u;
  const topY = tl.y + (tr.y - tl.y) * u;
  const botX = bl.x + (br.x - bl.x) * u;
  const botY = bl.y + (br.y - bl.y) * u;
  return {
    x: topX + (botX - topX) * v,
    y: topY + (botY - topY) * v,
  };
}

function warpTextureToQuad(
  ctx: CanvasRenderingContext2D,
  tex: HTMLCanvasElement,
  tl: Point2D,
  tr: Point2D,
  br: Point2D,
  bl: Point2D,
  gridSteps = 7
) {
  const tw = tex.width;
  const th = tex.height;
  for (let j = 0; j < gridSteps; j += 1) {
    const v0 = j / gridSteps;
    const v1 = (j + 1) / gridSteps;
    const sy0 = v0 * th;
    const sy1 = v1 * th;
    for (let i = 0; i < gridSteps; i += 1) {
      const u0 = i / gridSteps;
      const u1 = (i + 1) / gridSteps;
      const sx0 = u0 * tw;
      const sx1 = u1 * tw;

      const p00 = bilerpQuad(tl, tr, br, bl, u0, v0);
      const p10 = bilerpQuad(tl, tr, br, bl, u1, v0);
      const p11 = bilerpQuad(tl, tr, br, bl, u1, v1);
      const p01 = bilerpQuad(tl, tr, br, bl, u0, v1);

      drawAffineTriangle(
        ctx,
        tex,
        sx0,
        sy0,
        sx1,
        sy0,
        sx1,
        sy1,
        p00.x,
        p00.y,
        p10.x,
        p10.y,
        p11.x,
        p11.y
      );
      drawAffineTriangle(
        ctx,
        tex,
        sx0,
        sy0,
        sx1,
        sy1,
        sx0,
        sy1,
        p00.x,
        p00.y,
        p11.x,
        p11.y,
        p01.x,
        p01.y
      );
    }
  }
}

function warpLimbSegment(
  ctx: CanvasRenderingContext2D,
  tex: HTMLCanvasElement,
  pStart: Point2D,
  pEnd: Point2D,
  wStart: number,
  wEnd: number
) {
  const dx = pEnd.x - pStart.x;
  const dy = pEnd.y - pStart.y;
  const len = Math.hypot(dx, dy);
  if (len < 4) return;
  const nx = -dy / len;
  const ny = dx / len;

  const tl = { x: pStart.x + nx * (wStart / 2), y: pStart.y + ny * (wStart / 2) };
  const tr = { x: pStart.x - nx * (wStart / 2), y: pStart.y - ny * (wStart / 2) };
  const br = { x: pEnd.x - nx * (wEnd / 2), y: pEnd.y - ny * (wEnd / 2) };
  const bl = { x: pEnd.x + nx * (wEnd / 2), y: pEnd.y + ny * (wEnd / 2) };

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(tl.x, tl.y);
  ctx.lineTo(tr.x, tr.y);
  ctx.lineTo(br.x, br.y);
  ctx.lineTo(bl.x, bl.y);
  ctx.closePath();
  ctx.clip();
  warpTextureToQuad(ctx, tex, tl, tr, br, bl, 5);
  ctx.restore();
}

async function renderGeminiCompositeOnCanvas(
  session: FullBodyPhotoSession,
  look: CuratedLookVariation,
  tbCm: number,
  bbKg: number,
  analysis: GeminiStylingAnalysis
): Promise<string> {
  const [userImg, topPhoto, bottomPhoto, outerPhoto] = await Promise.all([
    loadHtmlImage(session.preprocessed.dataUrl),
    loadOptionalGarmentImage(look.atasan),
    loadOptionalGarmentImage(look.bawahan),
    loadOptionalGarmentImage(look.outer),
  ]);

  const maxH = 900;
  const scale = Math.min(
    1,
    maxH / Math.max(1, userImg.naturalHeight || userImg.height)
  );
  const cw = Math.max(
    320,
    Math.round((userImg.naturalWidth || userImg.width) * scale)
  );
  const ch = Math.max(
    440,
    Math.round((userImg.naturalHeight || userImg.height) * scale)
  );

  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return session.preprocessed.dataUrl;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(userImg, 0, 0, cw, ch);

  const { avgLum, warmthDelta } = sampleSceneAmbient(ctx, cw, ch);
  const profile = resolveLightingAndDrapeProfile(
    analysis.lightingFilter,
    analysis.fabricDrapeNote,
    avgLum,
    warmthDelta
  );

  const sourceLandmarks: RawPoseLandmark[] =
    session.poseValidation.isValid && session.rawPoseLandmarks
      ? session.rawPoseLandmarks
      : session.overlayLandmarks;

  const mapPt = (lm: RawPoseLandmark | undefined): Point2D | null => {
    if (!lm || (lm.visibility ?? 1) < 0.2) return null;
    return { x: lm.x * cw, y: lm.y * ch };
  };

  const mapped: (Point2D | null)[] = sourceLandmarks.map((lm) => mapPt(lm));
  const sh11 = mapped[11];
  const sh12 = mapped[12];
  if (!sh11 || !sh12) return canvas.toDataURL("image/jpeg", 0.92);

  const metrics = calculateBodyProfile(tbCm, bbKg);
  const effectiveWidthScale = metrics.widthScale * profile.drapeEase;
  const shSpan = Math.hypot(sh12.x - sh11.x, sh12.y - sh11.y);
  if (shSpan < 18) return canvas.toDataURL("image/jpeg", 0.92);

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

  // Offscreen garment composite layer for unified drop shadows & lighting harmony
  const garmentCanvas = document.createElement("canvas");
  garmentCanvas.width = cw;
  garmentCanvas.height = ch;
  const gctx = garmentCanvas.getContext("2d");
  if (!gctx) return canvas.toDataURL("image/jpeg", 0.92);
  gctx.imageSmoothingEnabled = true;
  gctx.imageSmoothingQuality = "high";

  // 1. PERSPECTIVE-WARPED BAWAHAN
  if (look.bawahan) {
    const bottomTex = buildWovenGarmentTexture(
      look.bawahan,
      profile,
      bottomPhoto
    );
    const lowerName = look.bawahan.nama.toLowerCase();
    const isShorts =
      lowerName.includes("pendek") || lowerName.includes("short");
    const isJeans =
      lowerName.includes("jeans") || lowerName.includes("denim");

    const rawHipSpan = Math.hypot(hip24.x - hip23.x, hip24.y - hip23.y);
    const hipSpan =
      Math.max(rawHipSpan * 1.18, shSpan * 0.72) * effectiveWidthScale;
    const thighW = hipSpan * 0.55;
    const kneeW = hipSpan * 0.43;
    const ankleW = hipSpan * 0.34;

    const is23Left = hip23.x <= hip24.x;
    const hLeft = is23Left ? hip23 : hip24;
    const hRight = is23Left ? hip24 : hip23;
    const kLeft = is23Left ? knee25 : knee26;
    const kRight = is23Left ? knee26 : knee25;
    const aLeft = is23Left ? ankle27 : ankle28;
    const aRight = is23Left ? ankle28 : ankle27;

    for (const leg of [
      { hip: hLeft, knee: kLeft, ankle: aLeft },
      { hip: hRight, knee: kRight, ankle: aRight },
    ]) {
      if (isShorts) {
        const shortEnd = {
          x:
            leg.hip.x +
            (leg.knee.x - leg.hip.x) * 0.82 * metrics.lengthScale,
          y:
            leg.hip.y +
            (leg.knee.y - leg.hip.y) * 0.82 * metrics.lengthScale,
        };
        warpLimbSegment(
          gctx,
          bottomTex,
          leg.hip,
          shortEnd,
          thighW,
          kneeW * 1.05
        );
      } else {
        warpLimbSegment(gctx, bottomTex, leg.hip, leg.knee, thighW, kneeW);
        // Smooth knee articulation bridge
        gctx.save();
        gctx.beginPath();
        gctx.arc(leg.knee.x, leg.knee.y, kneeW * 0.49, 0, Math.PI * 2);
        gctx.clip();
        gctx.drawImage(
          bottomTex,
          0,
          bottomTex.height * 0.4,
          bottomTex.width,
          bottomTex.height * 0.2,
          leg.knee.x - kneeW * 0.5,
          leg.knee.y - kneeW * 0.5,
          kneeW,
          kneeW
        );
        gctx.restore();

        const scaledAnkle = {
          x:
            leg.knee.x +
            (leg.ankle.x - leg.knee.x) * Math.min(1.06, metrics.lengthScale),
          y:
            leg.knee.y +
            (leg.ankle.y - leg.knee.y) * Math.min(1.06, metrics.lengthScale),
        };
        warpLimbSegment(
          gctx,
          bottomTex,
          leg.knee,
          scaledAnkle,
          kneeW,
          ankleW
        );

        // Subtle knee crease shadow & hem stitch
        gctx.save();
        gctx.strokeStyle = "rgba(15, 23, 42, 0.18)";
        gctx.lineWidth = 1.6;
        gctx.beginPath();
        gctx.arc(leg.knee.x, leg.knee.y, kneeW * 0.28, 0.15 * Math.PI, 0.85 * Math.PI);
        gctx.stroke();

        if (isJeans) {
          gctx.strokeStyle = "rgba(245, 158, 11, 0.55)";
          gctx.lineWidth = 2;
          gctx.beginPath();
          gctx.moveTo(scaledAnkle.x - ankleW * 0.44, scaledAnkle.y);
          gctx.lineTo(scaledAnkle.x + ankleW * 0.44, scaledAnkle.y);
          gctx.stroke();
        }
        gctx.restore();
      }
    }

    // Perspective-warped pelvis/waist block
    const hDx = hRight.x - hLeft.x;
    const hDy = hRight.y - hLeft.y;
    const hLen = Math.max(1, Math.hypot(hDx, hDy));
    const ux = hDx / hLen;
    const uy = hDy / hLen;
    let px = -uy;
    let py = ux;
    if (py < 0) {
      px = -px;
      py = -py;
    }
    const outerPad = hipSpan * 0.16;
    const waistRise = hipSpan * 0.16;
    const crotchDrop = hipSpan * 0.35;
    const topL = {
      x: hLeft.x - ux * outerPad - px * waistRise,
      y: hLeft.y - uy * outerPad - py * waistRise,
    };
    const topR = {
      x: hRight.x + ux * outerPad - px * waistRise,
      y: hRight.y + uy * outerPad - py * waistRise,
    };
    const botR = {
      x: hRight.x + ux * (outerPad * 0.86) + px * crotchDrop,
      y: hRight.y + uy * (outerPad * 0.86) + py * crotchDrop,
    };
    const botL = {
      x: hLeft.x - ux * (outerPad * 0.86) + px * crotchDrop,
      y: hLeft.y - uy * (outerPad * 0.86) + py * crotchDrop,
    };
    const crotchCtrl = {
      x: (hLeft.x + hRight.x) / 2 + px * (crotchDrop * 1.1),
      y: (hLeft.y + hRight.y) / 2 + py * (crotchDrop * 1.1),
    };

    gctx.save();
    gctx.beginPath();
    gctx.moveTo(topL.x, topL.y);
    gctx.lineTo(topR.x, topR.y);
    gctx.lineTo(botR.x, botR.y);
    gctx.quadraticCurveTo(crotchCtrl.x, crotchCtrl.y, botL.x, botL.y);
    gctx.closePath();
    gctx.clip();
    warpTextureToQuad(gctx, bottomTex, topL, topR, botR, botL, 6);
    gctx.restore();
  }

  // 1B. FOOTWEAR WITH GROUND AMBIENT OCCLUSION
  if (look.alasKaki && mapped[27] && mapped[28]) {
    const shoeShadowSpan = Math.max(18, shSpan * 0.24);
    gctx.save();
    gctx.fillStyle = "rgba(15, 23, 42, 0.24)";
    for (const ank of [ankle27, ankle28]) {
      gctx.beginPath();
      gctx.ellipse(
        ank.x,
        ank.y + shoeShadowSpan * 0.42,
        shoeShadowSpan * 0.85,
        shoeShadowSpan * 0.22,
        0,
        0,
        Math.PI * 2
      );
      gctx.fill();
    }
    gctx.restore();

    drawFootwearOverlay(
      gctx,
      look.alasKaki,
      ankle27,
      ankle28,
      mapped[31],
      mapped[32],
      shSpan
    );
  }

  // 2. PERSPECTIVE-WARPED ATASAN WITH CAST WAIST SHADOW
  if (look.atasan) {
    const topTex = buildWovenGarmentTexture(look.atasan, profile, topPhoto);
    const lowerName = look.atasan.nama.toLowerCase();
    const isCrewneck =
      lowerName.includes("kaos") ||
      lowerName.includes("t-shirt") ||
      lowerName.includes("tee") ||
      lowerName.includes("oversized");

    const sideA = { sh: sh11, el: mapped[13], wr: mapped[15], hip: hip23 };
    const sideB = { sh: sh12, el: mapped[14], wr: mapped[16], hip: hip24 };
    const left = sideA.sh.x <= sideB.sh.x ? sideA : sideB;
    const right = sideA.sh.x <= sideB.sh.x ? sideB : sideA;

    const shDx = right.sh.x - left.sh.x;
    const shDy = right.sh.y - left.sh.y;
    const ux = shDx / shSpan;
    const uy = shDy / shSpan;
    const shMid = {
      x: (left.sh.x + right.sh.x) / 2,
      y: (left.sh.y + right.sh.y) / 2,
    };
    const hipMid = {
      x: (left.hip.x + right.hip.x) / 2,
      y: (left.hip.y + right.hip.y) / 2,
    };
    const tDx = hipMid.x - shMid.x;
    const tDy = hipMid.y - shMid.y;
    const torsoLen = Math.max(shSpan * 1.12, Math.hypot(tDx, tDy));
    const vx = tDx / torsoLen;
    const vy = tDy / torsoLen;

    const shoulderOutPad = shSpan * 0.145 * effectiveWidthScale;
    const waistOutPad = shSpan * 0.125 * effectiveWidthScale;
    const hipOverlap = shSpan * 0.165 * metrics.lengthScale;

    const sOutL = {
      x: left.sh.x - ux * shoulderOutPad,
      y: left.sh.y - uy * shoulderOutPad,
    };
    const sOutR = {
      x: right.sh.x + ux * shoulderOutPad,
      y: right.sh.y + uy * shoulderOutPad,
    };
    const neckHalf = shSpan * 0.205;
    const neckL = {
      x: shMid.x - ux * neckHalf - vx * (shSpan * 0.025),
      y: shMid.y - uy * neckHalf - vy * (shSpan * 0.025),
    };
    const neckR = {
      x: shMid.x + ux * neckHalf - vx * (shSpan * 0.025),
      y: shMid.y + uy * neckHalf - vy * (shSpan * 0.025),
    };
    const neckScoopCtrl = {
      x: shMid.x + vx * (shSpan * (isCrewneck ? 0.165 : 0.135)),
      y: shMid.y + vy * (shSpan * (isCrewneck ? 0.165 : 0.135)),
    };
    const hemL = {
      x: left.hip.x - ux * waistOutPad + vx * hipOverlap,
      y: left.hip.y - uy * waistOutPad + vy * hipOverlap,
    };
    const hemR = {
      x: right.hip.x + ux * waistOutPad + vx * hipOverlap,
      y: right.hip.y + uy * waistOutPad + vy * hipOverlap,
    };
    const hemMidCtrl = {
      x: (hemL.x + hemR.x) / 2 + vx * (shSpan * 0.085),
      y: (hemL.y + hemR.y) / 2 + vy * (shSpan * 0.085),
    };

    // Cast hem contact shadow onto bawahan underneath
    gctx.save();
    gctx.strokeStyle = "rgba(15, 23, 42, 0.24)";
    gctx.lineWidth = Math.max(4, shSpan * 0.045);
    gctx.filter = "blur(3px)";
    gctx.beginPath();
    gctx.moveTo(hemL.x, hemL.y + 3);
    gctx.quadraticCurveTo(hemMidCtrl.x, hemMidCtrl.y + 4, hemR.x, hemR.y + 3);
    gctx.stroke();
    gctx.restore();

    const sleeveUpperW = shSpan * 0.345 * effectiveWidthScale;
    const sleeveElbowW = shSpan * 0.275 * effectiveWidthScale;
    const sleeveWristW = shSpan * 0.215 * effectiveWidthScale;

    for (const arm of [
      { anchor: sOutL, sideSign: -1, el: left.el, wr: left.wr },
      { anchor: sOutR, sideSign: 1, el: right.el, wr: right.wr },
    ]) {
      const elbowPt =
        arm.el ?? {
          x:
            arm.anchor.x +
            ux * arm.sideSign * shSpan * 0.24 +
            vx * shSpan * 0.62,
          y:
            arm.anchor.y +
            uy * arm.sideSign * shSpan * 0.24 +
            vy * shSpan * 0.62,
        };

      if (isCrewneck) {
        const teeEnd = {
          x: arm.anchor.x + (elbowPt.x - arm.anchor.x) * 0.79,
          y: arm.anchor.y + (elbowPt.y - arm.anchor.y) * 0.79,
        };
        warpLimbSegment(
          gctx,
          topTex,
          arm.anchor,
          teeEnd,
          sleeveUpperW * 1.05,
          sleeveElbowW * 1.08
        );
      } else {
        warpLimbSegment(
          gctx,
          topTex,
          arm.anchor,
          elbowPt,
          sleeveUpperW,
          sleeveElbowW
        );
        const wristPt =
          arm.wr ?? {
            x: elbowPt.x + (elbowPt.x - arm.anchor.x) * 0.85,
            y: elbowPt.y + (elbowPt.y - arm.anchor.y) * 0.85,
          };
        warpLimbSegment(
          gctx,
          topTex,
          elbowPt,
          wristPt,
          sleeveElbowW,
          sleeveWristW
        );
      }
    }

    // Perspective-warped torso clipped cleanly around neck & curved hem
    gctx.save();
    gctx.beginPath();
    gctx.moveTo(neckL.x, neckL.y);
    gctx.quadraticCurveTo(neckScoopCtrl.x, neckScoopCtrl.y, neckR.x, neckR.y);
    gctx.lineTo(sOutR.x, sOutR.y);
    gctx.lineTo(hemR.x, hemR.y);
    gctx.quadraticCurveTo(hemMidCtrl.x, hemMidCtrl.y, hemL.x, hemL.y);
    gctx.lineTo(sOutL.x, sOutL.y);
    gctx.closePath();
    gctx.clip();
    warpTextureToQuad(gctx, topTex, sOutL, sOutR, hemR, hemL, 8);

    // Collar / placket realistic depth inside torso clip
    const lightTop = isLightHex(look.atasan.warnaHex);
    const neckBottomCenter = {
      x: 0.25 * neckL.x + 0.5 * neckScoopCtrl.x + 0.25 * neckR.x,
      y: 0.25 * neckL.y + 0.5 * neckScoopCtrl.y + 0.25 * neckR.y,
    };
    const hemCenter = {
      x: (hemL.x + hemR.x) / 2 + vx * (shSpan * 0.04),
      y: (hemL.y + hemR.y) / 2 + vy * (shSpan * 0.04),
    };

    if (isCrewneck) {
      gctx.strokeStyle = lightTop
        ? "rgba(15, 23, 42, 0.2)"
        : "rgba(255, 255, 255, 0.18)";
      gctx.lineWidth = Math.max(3.5, shSpan * 0.038);
      gctx.beginPath();
      gctx.moveTo(neckL.x, neckL.y);
      gctx.quadraticCurveTo(neckScoopCtrl.x, neckScoopCtrl.y, neckR.x, neckR.y);
      gctx.stroke();
    } else {
      gctx.strokeStyle = lightTop
        ? "rgba(15, 23, 42, 0.12)"
        : "rgba(255, 255, 255, 0.14)";
      gctx.lineWidth = Math.max(4, shSpan * 0.05);
      gctx.beginPath();
      gctx.moveTo(neckBottomCenter.x, neckBottomCenter.y);
      gctx.lineTo(hemCenter.x, hemCenter.y);
      gctx.stroke();

      for (const t of [0.18, 0.36, 0.54, 0.72, 0.88]) {
        const bx = neckBottomCenter.x + (hemCenter.x - neckBottomCenter.x) * t;
        const by = neckBottomCenter.y + (hemCenter.y - neckBottomCenter.y) * t;
        gctx.beginPath();
        gctx.arc(bx, by, Math.max(1.8, shSpan * 0.014), 0, Math.PI * 2);
        gctx.fillStyle = lightTop ? "#94A3B8" : "#E2E8F0";
        gctx.fill();
      }
    }
    gctx.restore();
  }

  // 3. PERSPECTIVE-WARPED OUTER LAYER WITH LAYERED LAPEL DROP SHADOW
  if (look.outer) {
    const outerTex = buildWovenGarmentTexture(
      look.outer,
      profile,
      outerPhoto
    );
    const sideA = { sh: sh11, el: mapped[13], wr: mapped[15], hip: hip23 };
    const sideB = { sh: sh12, el: mapped[14], wr: mapped[16], hip: hip24 };
    const left = sideA.sh.x <= sideB.sh.x ? sideA : sideB;
    const right = sideA.sh.x <= sideB.sh.x ? sideB : sideA;

    const shDx = right.sh.x - left.sh.x;
    const shDy = right.sh.y - left.sh.y;
    const ux = shDx / shSpan;
    const uy = shDy / shSpan;
    const shMid = {
      x: (left.sh.x + right.sh.x) / 2,
      y: (left.sh.y + right.sh.y) / 2,
    };
    const hipMid = {
      x: (left.hip.x + right.hip.x) / 2,
      y: (left.hip.y + right.hip.y) / 2,
    };
    const tDx = hipMid.x - shMid.x;
    const tDy = hipMid.y - shMid.y;
    const torsoLen = Math.max(shSpan * 1.12, Math.hypot(tDx, tDy));
    const vx = tDx / torsoLen;
    const vy = tDy / torsoLen;

    const shoulderOutPad = shSpan * 0.185 * effectiveWidthScale;
    const waistOutPad = shSpan * 0.165 * effectiveWidthScale;
    const hipOverlap = shSpan * 0.21 * metrics.lengthScale;
    const openHalfGap = shSpan * 0.145;

    const sOutL = {
      x: left.sh.x - ux * shoulderOutPad,
      y: left.sh.y - uy * shoulderOutPad,
    };
    const sOutR = {
      x: right.sh.x + ux * shoulderOutPad,
      y: right.sh.y + uy * shoulderOutPad,
    };

    const sleeveUpperW = shSpan * 0.385 * effectiveWidthScale;
    const sleeveElbowW = shSpan * 0.305 * effectiveWidthScale;
    const sleeveWristW = shSpan * 0.245 * effectiveWidthScale;

    for (const arm of [
      { anchor: sOutL, sideSign: -1, el: left.el, wr: left.wr },
      { anchor: sOutR, sideSign: 1, el: right.el, wr: right.wr },
    ]) {
      const elbowPt =
        arm.el ?? {
          x:
            arm.anchor.x +
            ux * arm.sideSign * shSpan * 0.25 +
            vx * shSpan * 0.62,
          y:
            arm.anchor.y +
            uy * arm.sideSign * shSpan * 0.25 +
            vy * shSpan * 0.62,
        };
      warpLimbSegment(
        gctx,
        outerTex,
        arm.anchor,
        elbowPt,
        sleeveUpperW,
        sleeveElbowW
      );
      const wristPt =
        arm.wr ?? {
          x: elbowPt.x + (elbowPt.x - arm.anchor.x) * 0.85,
          y: elbowPt.y + (elbowPt.y - arm.anchor.y) * 0.85,
        };
      warpLimbSegment(
        gctx,
        outerTex,
        elbowPt,
        wristPt,
        sleeveElbowW,
        sleeveWristW
      );
    }

    for (const side of [-1, 1] as const) {
      const shOuter = side === -1 ? sOutL : sOutR;
      const hipBase = side === -1 ? left.hip : right.hip;
      const neckOuter = {
        x: shMid.x + ux * side * (shSpan * 0.235) - vx * (shSpan * 0.035),
        y: shMid.y + uy * side * (shSpan * 0.235) - vy * (shSpan * 0.035),
      };
      const innerTop = {
        x: shMid.x + ux * side * openHalfGap + vx * (shSpan * 0.135),
        y: shMid.y + uy * side * openHalfGap + vy * (shSpan * 0.135),
      };
      const innerBottom = {
        x: hipMid.x + ux * side * openHalfGap + vx * hipOverlap,
        y: hipMid.y + uy * side * openHalfGap + vy * hipOverlap,
      };
      const outerBottom = {
        x: hipBase.x + ux * side * waistOutPad + vx * hipOverlap,
        y: hipBase.y + uy * side * waistOutPad + vy * hipOverlap,
      };

      // Inner lapel drop shadow cast onto inner shirt
      gctx.save();
      gctx.strokeStyle = "rgba(15, 23, 42, 0.28)";
      gctx.lineWidth = Math.max(4, shSpan * 0.04);
      gctx.filter = "blur(3px)";
      gctx.beginPath();
      gctx.moveTo(innerTop.x - side * 2, innerTop.y + 2);
      gctx.lineTo(innerBottom.x - side * 2, innerBottom.y + 2);
      gctx.stroke();
      gctx.restore();

      const panelTL = side === -1 ? shOuter : neckOuter;
      const panelTR = side === -1 ? neckOuter : shOuter;
      const panelBR = side === -1 ? innerBottom : outerBottom;
      const panelBL = side === -1 ? outerBottom : innerBottom;

      gctx.save();
      gctx.beginPath();
      gctx.moveTo(neckOuter.x, neckOuter.y);
      gctx.lineTo(shOuter.x, shOuter.y);
      gctx.lineTo(outerBottom.x, outerBottom.y);
      gctx.lineTo(innerBottom.x, innerBottom.y);
      gctx.lineTo(innerTop.x, innerTop.y);
      gctx.closePath();
      gctx.clip();
      warpTextureToQuad(gctx, outerTex, panelTL, panelTR, panelBR, panelBL, 6);
      gctx.restore();

      // Garment-specific lapel / zipper edge detail on open outerwear
      const lowerOuterName = look.outer.nama.toLowerCase();
      const outRgb = parseHexRgb(look.outer.warnaHex);
      if (lowerOuterName.includes("blazer")) {
        const lapelMid = {
          x: innerTop.x - ux * side * (shSpan * 0.085) + vx * (shSpan * 0.16),
          y: innerTop.y - uy * side * (shSpan * 0.085) + vy * (shSpan * 0.16),
        };
        const lapelTip = {
          x: innerTop.x + (innerBottom.x - innerTop.x) * 0.52,
          y: innerTop.y + (innerBottom.y - innerTop.y) * 0.52,
        };
        gctx.save();
        gctx.fillStyle = `rgba(${clampChannel(outRgb.r * 1.14)}, ${clampChannel(
          outRgb.g * 1.14
        )}, ${clampChannel(outRgb.b * 1.14)}, 0.92)`;
        gctx.strokeStyle = "rgba(15, 23, 42, 0.24)";
        gctx.lineWidth = Math.max(1.5, shSpan * 0.014);
        gctx.beginPath();
        gctx.moveTo(neckOuter.x, neckOuter.y);
        gctx.lineTo(innerTop.x, innerTop.y);
        gctx.lineTo(lapelTip.x, lapelTip.y);
        gctx.lineTo(lapelMid.x, lapelMid.y);
        gctx.closePath();
        gctx.fill();
        gctx.stroke();
        gctx.restore();
      } else if (
        lowerOuterName.includes("bomber") ||
        lowerOuterName.includes("hoodie")
      ) {
        gctx.save();
        gctx.strokeStyle = lowerOuterName.includes("bomber")
          ? "rgba(226, 232, 240, 0.72)"
          : "rgba(15, 23, 42, 0.28)";
        gctx.lineWidth = Math.max(1.8, shSpan * 0.016);
        gctx.setLineDash([4, 3]);
        gctx.beginPath();
        gctx.moveTo(innerTop.x, innerTop.y);
        gctx.lineTo(innerBottom.x, innerBottom.y);
        gctx.stroke();
        gctx.restore();
      }
    }

    // Hoodie hood collar / Bomber varsity ribbed collar around neckline
    const lowerOuterName = look.outer.nama.toLowerCase();
    const outRgb = parseHexRgb(look.outer.warnaHex);
    if (lowerOuterName.includes("hoodie")) {
      gctx.save();
      gctx.strokeStyle = `rgb(${clampChannel(outRgb.r * 0.85)}, ${clampChannel(
        outRgb.g * 0.85
      )}, ${clampChannel(outRgb.b * 0.85)})`;
      gctx.lineWidth = Math.max(6, shSpan * 0.085);
      gctx.lineCap = "round";
      gctx.beginPath();
      gctx.arc(shMid.x, shMid.y - shSpan * 0.02, shSpan * 0.24, Math.PI * 0.88, Math.PI * 0.12, true);
      gctx.stroke();
      // Drawstrings
      gctx.strokeStyle = "#E2E8F0";
      gctx.lineWidth = Math.max(1.8, shSpan * 0.015);
      for (const s of [-1, 1]) {
        const dsX = shMid.x + ux * s * (shSpan * 0.13);
        const dsY = shMid.y + vy * (shSpan * 0.11);
        gctx.beginPath();
        gctx.moveTo(dsX, dsY);
        gctx.lineTo(dsX + vx * (shSpan * 0.22), dsY + vy * (shSpan * 0.22));
        gctx.stroke();
      }
      gctx.restore();
    } else if (lowerOuterName.includes("bomber")) {
      gctx.save();
      gctx.strokeStyle = `rgb(${clampChannel(outRgb.r * 0.76)}, ${clampChannel(
        outRgb.g * 0.76
      )}, ${clampChannel(outRgb.b * 0.76)})`;
      gctx.lineWidth = Math.max(5, shSpan * 0.06);
      gctx.lineCap = "round";
      gctx.beginPath();
      gctx.arc(shMid.x, shMid.y + shSpan * 0.01, shSpan * 0.22, Math.PI * 0.85, Math.PI * 0.15, true);
      gctx.stroke();
      gctx.restore();
    }
  }

  // 3B. LANDMARKED ACCESSORY
  if (look.aksesoris) {
    drawLayer3Accessory(gctx, look.aksesoris, mapped, shSpan);
  }

  // 4. HARMONIZE GARMENT AMBIENT LIGHTING TO GEMINI'S ANALYSIS
  gctx.save();
  gctx.globalCompositeOperation = "source-atop";
  const ambGrad = gctx.createLinearGradient(
    profile.lightDirX <= 0 ? 0 : cw,
    ch * 0.1,
    profile.lightDirX <= 0 ? cw : 0,
    ch * 0.9
  );
  ambGrad.addColorStop(
    0,
    `rgba(${profile.tintR}, ${profile.tintG}, ${profile.tintB}, ${profile.tintAlpha})`
  );
  ambGrad.addColorStop(
    0.55,
    `rgba(${profile.tintR}, ${profile.tintG}, ${profile.tintB}, ${(
      profile.tintAlpha * 0.45
    ).toFixed(3)})`
  );
  ambGrad.addColorStop(1, "rgba(15, 23, 42, 0.14)");
  gctx.fillStyle = ambGrad;
  gctx.fillRect(0, 0, cw, ch);
  gctx.restore();

  // 5. COMPOSITE WITH MULTI-PASS REALISTIC DROP SHADOWS ONTO USER'S REAL PHOTO
  // Pass A: Soft wide ambient occlusion shadow
  ctx.save();
  ctx.shadowColor = `rgba(15, 23, 42, ${profile.aoAlpha})`;
  ctx.shadowBlur = profile.shadowBlur;
  ctx.shadowOffsetX = -profile.lightDirX * 8;
  ctx.shadowOffsetY = 6;
  ctx.drawImage(garmentCanvas, 0, 0);
  ctx.restore();

  // Pass B: Crisp directional contact shadow + lit garments
  ctx.save();
  ctx.shadowColor = `rgba(15, 23, 42, ${profile.contactAlpha})`;
  ctx.shadowBlur = 4.5;
  ctx.shadowOffsetX = -profile.lightDirX * 2.5;
  ctx.shadowOffsetY = 2.5;
  ctx.drawImage(garmentCanvas, 0, 0);
  ctx.restore();

  // Pass C: Subtle scene-wide ambient lighting cohesion glaze
  ctx.save();
  ctx.globalAlpha = 0.035;
  ctx.fillStyle = `rgb(${profile.tintR}, ${profile.tintG}, ${profile.tintB})`;
  ctx.fillRect(0, 0, cw, ch);
  ctx.restore();

  return canvas.toDataURL("image/jpeg", 0.92);
}

function describeColorEnClient(hex: string, customName?: string): string {
  const c = getColorNameFromHex(hex, customName).toLowerCase();
  if (c.includes("putih gading")) return "ivory white";
  if (c.includes("putih")) return "white";
  if (c.includes("charcoal")) return "charcoal grey";
  if (c.includes("hitam")) return "black";
  if (c.includes("abu") || c.includes("slate")) return "grey";
  if (c.includes("cream") || c.includes("krem")) return "cream";
  if (c.includes("navy")) return "navy";
  if (c.includes("dark blue") || c.includes("denim")) return "dark blue";
  if (c.includes("biru")) return "blue";
  if (c.includes("sage")) return "sage green";
  if (c.includes("emerald") || c.includes("hijau")) return "emerald green";
  if (c.includes("cokelat") || c.includes("coklat") || c.includes("espresso"))
    return "brown";
  if (c.includes("terracotta")) return "terracotta";
  return "neutral";
}

function buildClientLookGarmentDescription(look: CuratedLookVariation): string {
  const patPrefix = (motif?: string) =>
    motif === "Garis"
      ? "striped "
      : motif === "Kotak-kotak"
        ? "plaid "
        : "";

  const outerDesc = (() => {
    if (!look.outer) return "";
    const lower = look.outer.nama.toLowerCase();
    const col = describeColorEnClient(look.outer.warnaHex, look.outer.warnaNama);
    const pat = patPrefix(look.outer.motif);
    if (lower.includes("blazer")) {
      return `${lower.includes("kasual") ? "casual " : "tailored "}${pat}${col} blazer`;
    }
    if (lower.includes("bomber")) return `${pat}${col} bomber jacket`;
    if (lower.includes("hoodie")) return `${pat}${col} fleece zip hoodie jacket`;
    if (lower.includes("kardigan") || lower.includes("cardigan"))
      return `${pat}${col} knit cardigan`;
    return `${pat}${col} casual jacket`;
  })();

  const topDesc = (() => {
    if (!look.atasan) return "";
    const lower = look.atasan.nama.toLowerCase();
    const col = describeColorEnClient(
      look.atasan.warnaHex,
      look.atasan.warnaNama
    );
    const pat = patPrefix(look.atasan.motif);
    if (lower.includes("oxford")) return `${pat}${col} oxford shirt`;
    if (lower.includes("flanel")) return `${pat}${col} flannel shirt`;
    if (lower.includes("kemeja")) return `${pat}${col} button-down shirt`;
    if (lower.includes("kaos") || lower.includes("t-shirt")) {
      return `${pat}${col} ${lower.includes("oversized") ? "oversized " : "crewneck "}t-shirt`;
    }
    return `${pat}${col} casual shirt`;
  })();

  const bottomDesc = (() => {
    if (!look.bawahan) return "";
    const lower = look.bawahan.nama.toLowerCase();
    const col = describeColorEnClient(
      look.bawahan.warnaHex,
      look.bawahan.warnaNama
    );
    const pat = patPrefix(look.bawahan.motif);
    if (lower.includes("jeans") || lower.includes("denim"))
      return `${pat}${col} jeans`;
    if (lower.includes("chino")) return `${pat}${col} chino pants`;
    if (lower.includes("bahan") || lower.includes("formal"))
      return `${pat}${col} tailored trousers`;
    if (lower.includes("pendek") || lower.includes("short"))
      return `${pat}${col} casual shorts`;
    return `${pat}${col} pants`;
  })();

  let desc = "";
  if (outerDesc && topDesc && bottomDesc) {
    desc = `${outerDesc} layered open over a ${topDesc} and ${bottomDesc}`;
  } else if (outerDesc && topDesc) {
    desc = `${outerDesc} layered open over a ${topDesc}`;
  } else if (topDesc && bottomDesc) {
    desc = `${topDesc} worn with ${bottomDesc}`;
  } else {
    desc = topDesc || outerDesc || bottomDesc || "smart casual outfit";
  }

  return desc.replace(/\s+/g, " ").trim().slice(0, 190);
}

function paintStyledGarmentPath(
  ctx: CanvasRenderingContext2D,
  path: Path2D,
  item: GarmentItem,
  photo: HTMLImageElement | null,
  bbox: { x: number; y: number; w: number; h: number },
  shadowBlur = 22
) {
  const { r, g, b } = parseHexRgb(item.warnaHex);
  const light = isLightHex(item.warnaHex);
  const shade = (k: number) =>
    `rgb(${clampChannel(r * k)}, ${clampChannel(g * k)}, ${clampChannel(b * k)})`;

  // Soft studio contact shadow on white backdrop
  ctx.save();
  ctx.shadowColor = "rgba(15, 23, 42, 0.15)";
  ctx.shadowBlur = shadowBlur;
  ctx.shadowOffsetY = 8;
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

    if (item.motif === "Garis") {
      ctx.fillStyle = light ? shade(0.74) : shade(1.42);
      for (let x = bbox.x + 12; x < bbox.x + bbox.w; x += 26) {
        ctx.fillRect(x, bbox.y, 6, bbox.h);
      }
    } else if (item.motif === "Kotak-kotak") {
      ctx.globalAlpha = 0.3;
      ctx.fillStyle = light ? shade(0.62) : shade(1.55);
      for (let x = bbox.x; x < bbox.x + bbox.w; x += 48) {
        ctx.fillRect(x, bbox.y, 14, bbox.h);
      }
      for (let y = bbox.y; y < bbox.y + bbox.h; y += 48) {
        ctx.fillRect(bbox.x, y, bbox.w, 14);
      }
      ctx.globalAlpha = 1;
    }
  }

  // Cylindrical studio highlight & side shading
  const sideShade = ctx.createLinearGradient(bbox.x, 0, bbox.x + bbox.w, 0);
  sideShade.addColorStop(0, "rgba(15, 23, 42, 0.15)");
  sideShade.addColorStop(0.42, "rgba(255, 255, 255, 0.1)");
  sideShade.addColorStop(1, "rgba(15, 23, 42, 0.17)");
  ctx.fillStyle = sideShade;
  ctx.fillRect(bbox.x, bbox.y, bbox.w, bbox.h);
  ctx.restore();

  ctx.save();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = light ? "rgba(100, 116, 139, 0.45)" : shade(0.68);
  ctx.stroke(path);
  ctx.restore();
}

/**
 * Builds a clean studio white-background multi-layer flat-lay garment image (768×1024 JPEG)
 * for Hugging Face VTON Spaces: inspects Atasan, Outer, Bawahan, and Alas Kaki so when an Outer
 * (Blazer Kasual, Jaket Bomber, Hoodie Fleece) is present, it is visibly layered open over the
 * inner Top with accurate hex colors for outer, inner top, and bottom.
 */
async function renderGarmentReferenceImage(
  look: CuratedLookVariation
): Promise<{
  dataUrl: string;
  description: string;
  isMultiLayer: boolean;
} | null> {
  if (!look.atasan && !look.outer && !look.bawahan) return null;

  const cw = 768;
  const ch = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  // Clean #FFFFFF studio background
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, cw, ch);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const description = buildClientLookGarmentDescription(look);
  const [topPhoto, outerPhoto, bottomPhoto] = await Promise.all([
    loadOptionalGarmentImage(look.atasan),
    loadOptionalGarmentImage(look.outer),
    loadOptionalGarmentImage(look.bawahan),
  ]);

  // If no Outer and no Bottom, and Top has an uploaded real product photo, center it cleanly
  if (!look.outer && !look.bawahan && look.atasan && topPhoto && topPhoto.naturalWidth > 0) {
    const pad = 56;
    const scale = Math.min(
      (cw - pad * 2) / topPhoto.naturalWidth,
      (ch - pad * 2) / topPhoto.naturalHeight
    );
    const dw = topPhoto.naturalWidth * scale;
    const dh = topPhoto.naturalHeight * scale;
    try {
      ctx.drawImage(topPhoto, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
      return {
        dataUrl: canvas.toDataURL("image/jpeg", 0.92),
        description,
        isMultiLayer: true,
      };
    } catch {
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, cw, ch);
    }
  }

  // 1. Coordinated Bottom (Bawahan) styled neatly beneath the upper hem (y = 736..950)
  if (look.bawahan) {
    const bottomPath = new Path2D();
    bottomPath.moveTo(240, 736);
    bottomPath.lineTo(528, 736);
    bottomPath.lineTo(546, 948);
    bottomPath.lineTo(404, 948);
    bottomPath.lineTo(384, 812);
    bottomPath.lineTo(364, 948);
    bottomPath.lineTo(222, 948);
    bottomPath.closePath();

    paintStyledGarmentPath(
      ctx,
      bottomPath,
      look.bawahan,
      bottomPhoto,
      { x: 222, y: 736, w: 324, h: 214 },
      18
    );

    if (look.bawahan.nama.toLowerCase().includes("jeans")) {
      ctx.save();
      ctx.strokeStyle = "rgba(245, 158, 11, 0.65)";
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 3]);
      ctx.beginPath();
      ctx.moveTo(242, 752);
      ctx.lineTo(526, 752);
      ctx.moveTo(384, 738);
      ctx.lineTo(384, 808);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Optional Footwear toe-cap accent below trouser cuffs (y = 954..988)
  if (look.alasKaki) {
    for (const cx of [292, 476]) {
      const shoePath = new Path2D();
      shoePath.roundRect(cx - 46, 954, 92, 34, 14);
      paintStyledGarmentPath(
        ctx,
        shoePath,
        look.alasKaki,
        null,
        { x: cx - 46, y: 954, w: 92, h: 34 },
        10
      );
    }
  }

  // 2. Inner Top (Atasan) rendered cleanly across neckline & chest
  if (look.atasan) {
    const lowerTop = look.atasan.nama.toLowerCase();
    const isCrewneck =
      lowerTop.includes("kaos") ||
      lowerTop.includes("t-shirt") ||
      lowerTop.includes("tee");

    const topPath = new Path2D();
    if (look.outer) {
      // Inner torso & neckline positioned cleanly underneath the open Outer
      topPath.moveTo(286, 142);
      topPath.quadraticCurveTo(384, isCrewneck ? 204 : 186, 482, 142);
      topPath.lineTo(532, 186);
      topPath.lineTo(534, 756);
      topPath.lineTo(234, 756);
      topPath.lineTo(236, 186);
      topPath.closePath();
    } else {
      topPath.moveTo(302, 150);
      topPath.quadraticCurveTo(384, isCrewneck ? 212 : 196, 466, 150);
      topPath.lineTo(568, 194);
      if (isCrewneck) {
        topPath.lineTo(672, 360);
        topPath.lineTo(594, 414);
      } else {
        topPath.lineTo(672, 696);
        topPath.lineTo(608, 714);
      }
      topPath.lineTo(540, 342);
      topPath.lineTo(548, 764);
      topPath.lineTo(220, 764);
      topPath.lineTo(228, 342);
      if (isCrewneck) {
        topPath.lineTo(174, 414);
        topPath.lineTo(96, 360);
      } else {
        topPath.lineTo(160, 714);
        topPath.lineTo(96, 696);
      }
      topPath.lineTo(200, 194);
      topPath.closePath();
    }

    paintStyledGarmentPath(
      ctx,
      topPath,
      look.atasan,
      topPhoto,
      { x: 96, y: 140, w: 576, h: 626 },
      22
    );

    // Shirt collar wings + center placket & buttons (visible inside open Outer!)
    const lightTop = isLightHex(look.atasan.warnaHex);
    ctx.save();
    if (!isCrewneck) {
      const topRgb = parseHexRgb(look.atasan.warnaHex);
      ctx.fillStyle = `rgb(${clampChannel(topRgb.r * 0.96)}, ${clampChannel(
        topRgb.g * 0.96
      )}, ${clampChannel(topRgb.b * 0.96)})`;
      ctx.strokeStyle = lightTop
        ? "rgba(100, 116, 139, 0.55)"
        : "rgba(255, 255, 255, 0.35)";
      ctx.lineWidth = 2;

      // Left & right pointed oxford collar wings
      const leftCollar = new Path2D();
      leftCollar.moveTo(308, 134);
      leftCollar.lineTo(382, 178);
      leftCollar.lineTo(346, 218);
      leftCollar.lineTo(294, 168);
      leftCollar.closePath();
      ctx.fill(leftCollar);
      ctx.stroke(leftCollar);

      const rightCollar = new Path2D();
      rightCollar.moveTo(460, 134);
      rightCollar.lineTo(474, 168);
      rightCollar.lineTo(422, 218);
      rightCollar.lineTo(386, 178);
      rightCollar.closePath();
      ctx.fill(rightCollar);
      ctx.stroke(rightCollar);

      // Center placket & buttons
      ctx.strokeStyle = lightTop
        ? "rgba(148, 163, 184, 0.45)"
        : "rgba(255, 255, 255, 0.22)";
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.moveTo(384, 182);
      ctx.lineTo(384, 750);
      ctx.stroke();

      for (const by of [235, 320, 405, 490, 575, 660]) {
        ctx.beginPath();
        ctx.arc(384, by, 4.2, 0, Math.PI * 2);
        ctx.fillStyle = lightTop ? "#94A3B8" : "#E2E8F0";
        ctx.fill();
      }
    } else {
      ctx.strokeStyle = lightTop
        ? "rgba(100, 116, 139, 0.4)"
        : "rgba(255, 255, 255, 0.24)";
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(306, 152);
      ctx.quadraticCurveTo(384, 210, 462, 152);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 3. Outer (Blazer Kasual / Jaket Bomber / Hoodie Fleece) layered VISIBLY OPEN over the inner Top
  if (look.outer) {
    const lowerOuter = look.outer.nama.toLowerCase();
    const isBlazer = lowerOuter.includes("blazer");
    const isBomber = lowerOuter.includes("bomber");
    const isHoodie = lowerOuter.includes("hoodie");
    const outRgb = parseHexRgb(look.outer.warnaHex);
    const shadeOut = (k: number) =>
      `rgb(${clampChannel(outRgb.r * k)}, ${clampChannel(
        outRgb.g * k
      )}, ${clampChannel(outRgb.b * k)})`;

    // Sculpted fleece hood behind collar when Outer is a Hoodie
    if (isHoodie) {
      const hoodPath = new Path2D();
      hoodPath.moveTo(262, 166);
      hoodPath.quadraticCurveTo(278, 76, 384, 72);
      hoodPath.quadraticCurveTo(490, 76, 506, 166);
      hoodPath.lineTo(458, 154);
      hoodPath.quadraticCurveTo(384, 126, 310, 154);
      hoodPath.closePath();
      ctx.save();
      ctx.fillStyle = shadeOut(0.88);
      ctx.strokeStyle = shadeOut(0.65);
      ctx.lineWidth = 2.4;
      ctx.fill(hoodPath);
      ctx.stroke(hoodPath);
      ctx.restore();
    }

    // Cast shadow from open jacket edges onto the inner Top
    ctx.save();
    ctx.fillStyle = "rgba(15, 23, 42, 0.16)";
    ctx.filter = "blur(6px)";
    ctx.fillRect(318, 174, 16, 580);
    ctx.fillRect(434, 174, 16, 580);
    ctx.restore();

    // Left open outer jacket panel + long sleeve
    const leftOuter = new Path2D();
    leftOuter.moveTo(298, 138);
    leftOuter.lineTo(324, 172);
    leftOuter.lineTo(330, isBlazer ? 748 : 776);
    if (isBlazer) {
      leftOuter.quadraticCurveTo(286, 784, 214, 778);
    } else {
      leftOuter.lineTo(214, 780);
    }
    leftOuter.lineTo(222, 346);
    leftOuter.lineTo(154, 736);
    leftOuter.lineTo(88, 718);
    leftOuter.lineTo(194, 188);
    leftOuter.closePath();

    // Right open outer jacket panel + long sleeve
    const rightOuter = new Path2D();
    rightOuter.moveTo(470, 138);
    rightOuter.lineTo(574, 188);
    rightOuter.lineTo(680, 718);
    rightOuter.lineTo(614, 736);
    rightOuter.lineTo(546, 346);
    rightOuter.lineTo(554, 780);
    if (isBlazer) {
      rightOuter.quadraticCurveTo(482, 784, 438, 748);
    } else {
      rightOuter.lineTo(438, 776);
    }
    rightOuter.lineTo(444, 172);
    rightOuter.closePath();

    paintStyledGarmentPath(
      ctx,
      leftOuter,
      look.outer,
      outerPhoto,
      { x: 88, y: 138, w: 246, h: 648 },
      24
    );
    paintStyledGarmentPath(
      ctx,
      rightOuter,
      look.outer,
      outerPhoto,
      { x: 434, y: 138, w: 246, h: 648 },
      24
    );

    // Specific outerwear tailoring details (notched blazer lapels / bomber trim & zipper / hoodie drawstrings)
    ctx.save();
    if (isBlazer) {
      ctx.fillStyle = shadeOut(1.12);
      ctx.strokeStyle = shadeOut(0.62);
      ctx.lineWidth = 2.2;

      const leftLapel = new Path2D();
      leftLapel.moveTo(296, 140);
      leftLapel.lineTo(326, 172);
      leftLapel.lineTo(330, 462);
      leftLapel.lineTo(278, 298);
      leftLapel.lineTo(298, 268);
      leftLapel.lineTo(276, 246);
      leftLapel.closePath();
      ctx.fill(leftLapel);
      ctx.stroke(leftLapel);

      const rightLapel = new Path2D();
      rightLapel.moveTo(472, 140);
      rightLapel.lineTo(492, 246);
      rightLapel.lineTo(470, 268);
      rightLapel.lineTo(490, 298);
      rightLapel.lineTo(438, 462);
      rightLapel.lineTo(442, 172);
      rightLapel.closePath();
      ctx.fill(rightLapel);
      ctx.stroke(rightLapel);
    } else if (isBomber) {
      // Ribbed varsity collar + metallic open zipper teeth + ribbed hem bands
      ctx.strokeStyle = shadeOut(0.74);
      ctx.lineWidth = 14;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(296, 144);
      ctx.lineTo(324, 174);
      ctx.moveTo(472, 144);
      ctx.lineTo(444, 174);
      ctx.stroke();

      ctx.strokeStyle = "#CBD5E1";
      ctx.lineWidth = 3.5;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(326, 176);
      ctx.lineTo(330, 774);
      ctx.moveTo(442, 176);
      ctx.lineTo(438, 774);
      ctx.stroke();
    } else if (isHoodie) {
      // Hoodie drawstrings & split kangaroo pocket lines
      ctx.strokeStyle = "#E2E8F0";
      ctx.lineWidth = 4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(316, 172);
      ctx.lineTo(312, 308);
      ctx.moveTo(452, 172);
      ctx.lineTo(456, 308);
      ctx.stroke();
    }
    ctx.restore();
  }

  return {
    dataUrl: canvas.toDataURL("image/jpeg", 0.92),
    description,
    isMultiLayer: true,
  };
}

export default function Studio3DTab() {
  const {
    items,
    cuacaAktif,
    selectedOutfit,
    setSelectedOutfit,
    setActiveTab,
  } = useWardrobe();

  const [viewMode, setViewMode] = useState<"3d" | "2d" | "ar" | "photo">("3d");
  const [arComboCursor, setArComboCursor] = useState<number>(0);
  const [tbCm, setTbCm] = useState<number>(168);
  const [bbKg, setBbKg] = useState<number>(65);
  const [siluet, setSiluet] = useState<AvatarSilhouette>("Pria");
  const [postur, setPostur] = useState<AvatarPosture>("Proporsional");

  const bodyProfile = useMemo(
    () => calculateBodyProfile(tbCm, bbKg),
    [tbCm, bbKg]
  );

  const handleUpdateBodyProfile = useCallback(
    (nextTb: number, nextBb: number) => {
      setTbCm(nextTb);
      setBbKg(nextBb);
      setPostur(calculateBodyProfile(nextTb, nextBb).postur);
    },
    []
  );
  const [lightingMode, setLightingMode] =
    useState<StudioLightingMode>("terang");
  const [autoRotate, setAutoRotate] = useState<boolean>(false);
  const [resetTrigger, setResetTrigger] = useState<number>(0);
  const [expandedCategory, setExpandedCategory] =
    useState<GarmentCategory | null>("Atasan");
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Scoped slot overrides keyed by base outfit ID so switching outfit in AI Stylist resets overrides cleanly
  const baseKey = selectedOutfit?.id ?? "default-wardrobe-top1";
  const [overrideState, setOverrideState] = useState<{
    key: string;
    map: Partial<Record<GarmentCategory, string | null>>;
  }>({ key: baseKey, map: {} });

  const activeOverrides = useMemo(
    () => (overrideState.key === baseKey ? overrideState.map : {}),
    [overrideState, baseKey]
  );

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3000);
  }, []);

  // Persistent Full-Body Photo session & client-side Gemini Virtual Try-On cache keyed by `photo + lookId`
  const [photoSession, setPhotoSession] = useState<FullBodyPhotoSession | null>(
    null
  );
  const [geminiTryOnCache, setGeminiTryOnCache] = useState<
    Record<string, GeminiTryOnAuditResult>
  >({});
  const [activeAuditedLook, setActiveAuditedLook] = useState<{
    photoKey: string;
    cacheKey: string;
    lookId: string;
    lookJudul: string;
    peringkat: number;
  } | null>(null);
  const [cardCompareModes, setCardCompareModes] = useState<
    Record<string, TryOnCompareViewMode>
  >({});
  const [loadingTryOnMap, setLoadingTryOnMap] = useState<
    Record<string, boolean>
  >({});
  const [queuedTryOnMap, setQueuedTryOnMap] = useState<Record<string, number>>(
    {}
  );
  const [tryOnErrorMap, setTryOnErrorMap] = useState<Record<string, string>>(
    {}
  );
  const [latestTryOnError, setLatestTryOnError] = useState<string | null>(null);
  const [autoRenderOnUpload, setAutoRenderOnUpload] = useState<boolean>(false);
  const [batchProgress, setBatchProgress] = useState<BatchRenderProgress>({
    isRunning: false,
    completed: 0,
    total: 5,
  });
  const [lightboxTarget, setLightboxTarget] = useState<{
    look: CuratedLookVariation;
    cacheKey: string;
  } | null>(null);
  const [lightboxMode, setLightboxMode] = useState<"side-by-side" | "slider">(
    "side-by-side"
  );
  const [lightboxSliderPct, setLightboxSliderPct] = useState<number>(50);

  // Shared 5 curated looks across Studio3DTab batch queue & FullBodyPhotoStage gallery
  const fiveCuratedLooks = useMemo(
    () => buildTwoCuratedLooks(items, cuacaAktif),
    [items, cuacaAktif]
  );

  // Sequential queue (`concurrency: 1` + 1000ms cooldown) refs to protect Hugging Face ZeroGPU token limits
  const inFlightTryOnKeysRef = useRef<Set<string>>(new Set());
  const tryOnQueueRef = useRef<
    {
      look: CuratedLookVariation;
      session: FullBodyPhotoSession;
      cacheKey: string;
      forceRetry: boolean;
    }[]
  >([]);
  const isQueueWorkerRunningRef = useRef<boolean>(false);
  const lastGpuFinishAtRef = useRef<number>(0);
  const activePhotoKeyRef = useRef<string | null>(null);
  const cacheRef = useRef<Record<string, GeminiTryOnAuditResult>>({});
  const bodyProfileRef = useRef(bodyProfile);
  const fiveCuratedLooksRef = useRef<CuratedLookVariation[]>(fiveCuratedLooks);
  const autoRenderOnUploadRef = useRef<boolean>(autoRenderOnUpload);
  const batchSessionRef = useRef<{
    active: boolean;
    photoKey: string;
    total: number;
  } | null>(null);

  useEffect(() => {
    cacheRef.current = geminiTryOnCache;
  }, [geminiTryOnCache]);

  useEffect(() => {
    bodyProfileRef.current = bodyProfile;
  }, [bodyProfile]);

  useEffect(() => {
    fiveCuratedLooksRef.current = fiveCuratedLooks;
  }, [fiveCuratedLooks]);

  useEffect(() => {
    autoRenderOnUploadRef.current = autoRenderOnUpload;
  }, [autoRenderOnUpload]);

  // Close Before/After Lightbox on Escape key
  useEffect(() => {
    if (!lightboxTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setLightboxTarget(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxTarget]);

  const syncQueuedPositionsState = useCallback(() => {
    const nextMap: Record<string, number> = {};
    tryOnQueueRef.current.forEach((task, index) => {
      nextMap[task.cacheKey] = index + 1;
    });
    setQueuedTryOnMap(nextMap);
  }, []);

  const executeSingleLookTryOn = useCallback(
    async (
      look: CuratedLookVariation,
      session: FullBodyPhotoSession,
      cacheKey: string,
      isPartOfBatch: boolean
    ): Promise<boolean> => {
      const currentBody = bodyProfileRef.current;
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

      inFlightTryOnKeysRef.current.add(cacheKey);
      setLoadingTryOnMap((prev) => ({ ...prev, [cacheKey]: true }));
      setLatestTryOnError(null);
      setTryOnErrorMap((prev) => {
        if (!prev[cacheKey]) return prev;
        const next = { ...prev };
        delete next[cacheKey];
        return next;
      });

      try {
        let garmentReference: {
          dataUrl: string;
          description: string;
          isMultiLayer: boolean;
        } | null = null;
        try {
          garmentReference = await renderGarmentReferenceImage(look);
        } catch {
          garmentReference = null;
        }

        const response = await fetch("/api/gemini-tryon", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            imageBase64: session.preprocessed.imageBase64,
            mimeType: session.preprocessed.mimeType,
            garmentImageBase64: garmentReference?.dataUrl,
            garmentMimeType: garmentReference ? "image/jpeg" : undefined,
            garmentIsMultiLayer: garmentReference?.isMultiLayer ?? false,
            garmentDescription: garmentReference?.description,
            items: formattedPayloadItems,
            tb: currentBody.tbCm,
            bb: currentBody.bbKg,
            recommendedSize: currentBody.size,
            bodyProfile: {
              tb: currentBody.tbCm,
              bb: currentBody.bbKg,
              recommendedSize: currentBody.size,
            },
          }),
        });

        const rawResponseText = await response.text();
        let data: Partial<GeminiTryOnResponsePayload> & { error?: string } = {};
        if (rawResponseText) {
          try {
            data = JSON.parse(rawResponseText) as Partial<
              GeminiTryOnResponsePayload
            > & {
              error?: string;
            };
          } catch {
            // Preserve rawResponseText when non-JSON error is returned
          }
        }

        if (
          !response.ok ||
          (typeof data.error === "string" && data.error.trim().length > 0)
        ) {
          const exactApiError =
            typeof data.error === "string" && data.error.trim().length > 0
              ? data.error.trim()
              : rawResponseText.trim() ||
                `HTTP ${response.status}: ${response.statusText || "Request Failed"}`;
          throw new Error(exactApiError);
        }

        // Ignore stale result if user replaced the photo while this request was running
        if (
          activePhotoKeyRef.current &&
          activePhotoKeyRef.current !== session.preprocessed.photoKey
        ) {
          return false;
        }

        const analysisPayload: GeminiStylingAnalysis = {
          fitScore:
            typeof data.fitScore === "number" && Number.isFinite(data.fitScore)
              ? Math.min(100, Math.max(0, Math.round(data.fitScore)))
              : 88,
          lightingFilter:
            typeof data.lightingFilter === "string" &&
            data.lightingFilter.trim().length > 0
              ? data.lightingFilter.trim()
              : "Cahaya Alami Seimbang",
          fabricDrapeNote:
            typeof data.fabricDrapeNote === "string" &&
            data.fabricDrapeNote.trim().length > 0
              ? data.fabricDrapeNote.trim()
              : `Jatuh kain ukuran ${currentBody.size} proporsional mengikuti postur tubuh.`,
          stylingVerdict:
            typeof data.stylingVerdict === "string" &&
            data.stylingVerdict.trim().length > 0
              ? data.stylingVerdict.trim()
              : "Perpaduan warna dan lapisan pakaian tampak proporsional serta serasi.",
        };

        const generatedImageUrl =
          typeof data.generatedImageUrl === "string" &&
          data.generatedImageUrl.trim().length > 0
            ? data.generatedImageUrl.trim()
            : null;
        const validSources: VirtualTryOnSource[] = [
          "cat-vton",
          "kolors-vton",
          "oot-diffusion",
        ];
        const tryOnSource: VirtualTryOnSource =
          generatedImageUrl &&
          data.tryOnSource &&
          validSources.includes(data.tryOnSource)
            ? data.tryOnSource
            : "cat-vton";
        if (!generatedImageUrl) throw new Error("Antrean GPU Full-Body AI sedang sibuk. Klik \"🔄 Coba Render Ulang\".");
        const tryOnStatusNote =
          typeof data.tryOnStatusNote === "string" &&
          data.tryOnStatusNote.trim().length > 0
            ? data.tryOnStatusNote.trim()
            : generatedImageUrl
              ? "Foto realistis dihasilkan oleh AI Virtual Try-On (Hugging Face)."
              : "Antrean GPU publik sedang sibuk, menampilkan komposit kanvas fotorealistis berlapis.";

        const compositeImageUrl =
          generatedImageUrl ??
          (await renderGeminiCompositeOnCanvas(
            session,
            look,
            currentBody.tbCm,
            currentBody.bbKg,
            analysisPayload
          ));

        const cachedEntry: GeminiTryOnAuditResult = {
          compositeImageUrl,
          generatedImageUrl,
          tryOnSource,
          tryOnStatusNote,
          fitScore: analysisPayload.fitScore,
          lightingFilter: analysisPayload.lightingFilter,
          fabricDrapeNote: analysisPayload.fabricDrapeNote,
          stylingVerdict: analysisPayload.stylingVerdict,
        };

        cacheRef.current = {
          ...cacheRef.current,
          [cacheKey]: cachedEntry,
        };
        setGeminiTryOnCache((prev) => ({
          ...prev,
          [cacheKey]: cachedEntry,
        }));
        setCardCompareModes((prev) => ({
          ...prev,
          [cacheKey]: "ai",
        }));
        setActiveAuditedLook({
          photoKey: session.preprocessed.photoKey,
          cacheKey,
          lookId: look.id,
          lookJudul: look.judul,
          peringkat: look.peringkat,
        });

        if (!isPartOfBatch) {
          showToast(
            generatedImageUrl
              ? `Foto Realistis AI & Audit Stylist untuk Look #${look.peringkat} siap ditampilkan!`
              : `Antrean GPU sibuk — Look #${look.peringkat} ditampilkan dengan komposit kanvas berlapis. Klik 🔄 Ulangi Render kapan saja.`
          );
        }
        return true;
      } catch (err) {
        const exactErrMsg =
          err instanceof Error ? err.message : String(err);
        setLatestTryOnError(exactErrMsg);
        setTryOnErrorMap((prev) => ({
          ...prev,
          [cacheKey]: exactErrMsg,
        }));
        return false;
      } finally {
        lastGpuFinishAtRef.current = Date.now();
        inFlightTryOnKeysRef.current.delete(cacheKey);
        setLoadingTryOnMap((prev) => ({ ...prev, [cacheKey]: false }));
      }
    },
    [showToast]
  );

  // Single sequential queue worker (`concurrency: 1` with 1-second cooldown between GPU jobs)
  const drainSequentialTryOnQueue = useCallback(async () => {
    if (isQueueWorkerRunningRef.current) return;
    isQueueWorkerRunningRef.current = true;

    try {
      while (tryOnQueueRef.current.length > 0) {
        const nextTask = tryOnQueueRef.current.shift()!;
        syncQueuedPositionsState();

        // Drop stale tasks if photo changed
        if (
          activePhotoKeyRef.current &&
          nextTask.session.preprocessed.photoKey !== activePhotoKeyRef.current
        ) {
          continue;
        }

        // Skip if already cached and not an explicit retry
        if (!nextTask.forceRetry && cacheRef.current[nextTask.cacheKey]) {
          setCardCompareModes((prev) => ({
            ...prev,
            [nextTask.cacheKey]: "ai",
          }));
          if (
            batchSessionRef.current?.active &&
            batchSessionRef.current.photoKey ===
              nextTask.session.preprocessed.photoKey
          ) {
            const doneCount = fiveCuratedLooksRef.current.filter(
              (l) =>
                Boolean(
                  cacheRef.current[
                    buildTryOnCacheKey(
                      nextTask.session.preprocessed.photoKey,
                      l.id
                    )
                  ]
                )
            ).length;
            setBatchProgress({
              isRunning: true,
              completed: doneCount,
              total: batchSessionRef.current.total,
            });
          }
          continue;
        }

        // Enforce 1-second (1000ms) cooldown between consecutive HF ZeroGPU jobs
        if (lastGpuFinishAtRef.current > 0) {
          const elapsed = Date.now() - lastGpuFinishAtRef.current;
          if (elapsed < 1000) {
            await new Promise<void>((resolve) =>
              setTimeout(resolve, 1000 - elapsed)
            );
          }
        }

        // Re-check photo freshness after cooldown sleep
        if (
          activePhotoKeyRef.current &&
          nextTask.session.preprocessed.photoKey !== activePhotoKeyRef.current
        ) {
          continue;
        }

        const isBatchActive = Boolean(
          batchSessionRef.current?.active &&
            batchSessionRef.current.photoKey ===
              nextTask.session.preprocessed.photoKey
        );

        await executeSingleLookTryOn(
          nextTask.look,
          nextTask.session,
          nextTask.cacheKey,
          isBatchActive
        );

        if (
          batchSessionRef.current?.active &&
          batchSessionRef.current.photoKey ===
            nextTask.session.preprocessed.photoKey
        ) {
          const doneCount = fiveCuratedLooksRef.current.filter((l) =>
            Boolean(
              cacheRef.current[
                buildTryOnCacheKey(nextTask.session.preprocessed.photoKey, l.id)
              ]
            )
          ).length;
          setBatchProgress({
            isRunning: tryOnQueueRef.current.length > 0,
            completed: doneCount,
            total: batchSessionRef.current.total,
          });
        }
      }

      if (batchSessionRef.current?.active) {
        const finishedPhotoKey = batchSessionRef.current.photoKey;
        const totalLooks = batchSessionRef.current.total;
        batchSessionRef.current = null;
        const doneCount = fiveCuratedLooksRef.current.filter((l) =>
          Boolean(
            cacheRef.current[buildTryOnCacheKey(finishedPhotoKey, l.id)]
          )
        ).length;
        setBatchProgress({
          isRunning: false,
          completed: doneCount,
          total: totalLooks,
        });
        showToast(
          `Selesai! ${doneCount}/${totalLooks} Look telah dirender. Klik foto hasil AI untuk membandingkan Foto Asli vs. Hasil AI.`
        );
      }
    } finally {
      isQueueWorkerRunningRef.current = false;
      syncQueuedPositionsState();
    }
  }, [executeSingleLookTryOn, showToast, syncQueuedPositionsState]);

  const startBatchRenderForSession = useCallback(
    (session: FullBodyPhotoSession) => {
      const looks = fiveCuratedLooksRef.current;
      if (!session.preprocessed.imageBase64 || looks.length === 0) return;

      const photoKey = session.preprocessed.photoKey;
      const total = looks.length;
      let alreadyCached = 0;
      const uncachedTasks: {
        look: CuratedLookVariation;
        session: FullBodyPhotoSession;
        cacheKey: string;
        forceRetry: boolean;
      }[] = [];

      const cachedModeUpdates: Record<string, TryOnCompareViewMode> = {};

      for (const look of looks) {
        const ck = buildTryOnCacheKey(photoKey, look.id);
        if (cacheRef.current[ck]) {
          alreadyCached += 1;
          cachedModeUpdates[ck] = "ai";
        } else if (
          !inFlightTryOnKeysRef.current.has(ck) &&
          !tryOnQueueRef.current.some((t) => t.cacheKey === ck)
        ) {
          uncachedTasks.push({
            look,
            session,
            cacheKey: ck,
            forceRetry: false,
          });
        }
      }

      if (Object.keys(cachedModeUpdates).length > 0) {
        setCardCompareModes((prev) => ({ ...prev, ...cachedModeUpdates }));
      }

      if (alreadyCached === total) {
        const firstLook = looks[0];
        const firstCk = buildTryOnCacheKey(photoKey, firstLook.id);
        setActiveAuditedLook({
          photoKey,
          cacheKey: firstCk,
          lookId: firstLook.id,
          lookJudul: firstLook.judul,
          peringkat: firstLook.peringkat,
        });
        setBatchProgress({ isRunning: false, completed: total, total });
        showToast(
          "Semua 5 Look sudah tersimpan di cache! Gunakan 🔄 Ulangi Render jika ingin merender ulang kartu tertentu."
        );
        return;
      }

      batchSessionRef.current = {
        active: true,
        photoKey,
        total,
      };
      setBatchProgress({
        isRunning: true,
        completed: alreadyCached,
        total,
      });

      if (uncachedTasks.length > 0) {
        tryOnQueueRef.current.push(...uncachedTasks);
        syncQueuedPositionsState();
      }
      void drainSequentialTryOnQueue();
    },
    [drainSequentialTryOnQueue, showToast, syncQueuedPositionsState]
  );

  const handlePhotoSessionChange = useCallback(
    (nextSession: FullBodyPhotoSession) => {
      activePhotoKeyRef.current = nextSession.preprocessed.photoKey;
      // Clear pending queue tasks belonging to any previous photo
      tryOnQueueRef.current = tryOnQueueRef.current.filter(
        (t) =>
          t.session.preprocessed.photoKey === nextSession.preprocessed.photoKey
      );
      batchSessionRef.current = null;
      syncQueuedPositionsState();
      setBatchProgress({
        isRunning: false,
        completed: fiveCuratedLooksRef.current.filter((l) =>
          Boolean(
            cacheRef.current[
              buildTryOnCacheKey(nextSession.preprocessed.photoKey, l.id)
            ]
          )
        ).length,
        total: fiveCuratedLooksRef.current.length || 5,
      });
      setPhotoSession(nextSession);
      setLatestTryOnError(null);

      if (autoRenderOnUploadRef.current) {
        startBatchRenderForSession(nextSession);
      }
    },
    [startBatchRenderForSession, syncQueuedPositionsState]
  );

  const handleChangeCardCompareMode = useCallback(
    (cacheKey: string, mode: TryOnCompareViewMode) => {
      setCardCompareModes((prev) => ({
        ...prev,
        [cacheKey]: mode,
      }));
    },
    []
  );

  const handleGenerateAllFiveLooks = useCallback(() => {
    if (!photoSession || !photoSession.preprocessed.imageBase64) {
      const uploadMsg =
        "Silakan unggah foto full-body terlebih dahulu sebelum merender 5 Look sekaligus.";
      setLatestTryOnError(uploadMsg);
      showToast(uploadMsg);
      return;
    }
    startBatchRenderForSession(photoSession);
  }, [photoSession, showToast, startBatchRenderForSession]);

  const handleRenderGeminiLook = useCallback(
    (look: CuratedLookVariation, options?: { forceRetry?: boolean }) => {
      if (!photoSession || !photoSession.preprocessed.imageBase64) {
        const uploadMsg =
          "Silakan unggah foto asli berformat JPEG, PNG, atau WebP terlebih dahulu.";
        setLatestTryOnError(uploadMsg);
        showToast(uploadMsg);
        return;
      }

      const forceRetry = Boolean(options?.forceRetry);
      activePhotoKeyRef.current = photoSession.preprocessed.photoKey;
      const cacheKey = buildTryOnCacheKey(
        photoSession.preprocessed.photoKey,
        look.id
      );

      // Client Cache hit (`photo + lookId`): switch immediately to cached AI composite unless retrying
      if (!forceRetry && cacheRef.current[cacheKey]) {
        setCardCompareModes((prev) => ({ ...prev, [cacheKey]: "ai" }));
        setLatestTryOnError(null);
        setActiveAuditedLook({
          photoKey: photoSession.preprocessed.photoKey,
          cacheKey,
          lookId: look.id,
          lookJudul: look.judul,
          peringkat: look.peringkat,
        });
        setTryOnErrorMap((prev) => {
          if (!prev[cacheKey]) return prev;
          const next = { ...prev };
          delete next[cacheKey];
          return next;
        });
        return;
      }

      // Guard against duplicate in-flight or already-queued job
      if (
        inFlightTryOnKeysRef.current.has(cacheKey) ||
        tryOnQueueRef.current.some((t) => t.cacheKey === cacheKey)
      ) {
        return;
      }

      tryOnQueueRef.current.push({
        look,
        session: photoSession,
        cacheKey,
        forceRetry,
      });
      syncQueuedPositionsState();
      void drainSequentialTryOnQueue();
    },
    [
      photoSession,
      showToast,
      syncQueuedPositionsState,
      drainSequentialTryOnQueue,
    ]
  );

  const handleOpenLightbox = useCallback(
    (look: CuratedLookVariation, cacheKey: string) => {
      setLightboxTarget({ look, cacheKey });
      setLightboxSliderPct(50);
    },
    []
  );

  const activeLightboxData = useMemo(() => {
    if (!lightboxTarget || !photoSession) return null;
    const modalAudit = geminiTryOnCache[lightboxTarget.cacheKey];
    if (!modalAudit) return null;
    const modalLook = lightboxTarget.look;
    const isModalLoading = Boolean(loadingTryOnMap[lightboxTarget.cacheKey]);
    const modalQueuePos = queuedTryOnMap[lightboxTarget.cacheKey] ?? 0;
    const modalItems = [
      { label: "Atasan", item: modalLook.atasan },
      { label: "Outer", item: modalLook.outer },
      { label: "Bawahan", item: modalLook.bawahan },
      { label: "Alas Kaki", item: modalLook.alasKaki },
      { label: "Aksesoris", item: modalLook.aksesoris },
    ].filter(
      (entry): entry is { label: string; item: GarmentItem } =>
        Boolean(entry.item)
    );
    const sourceBadgeLabel =
      modalAudit.tryOnSource === "cat-vton"
        ? "CatVTON (Hugging Face GPU)"
        : modalAudit.tryOnSource === "kolors-vton"
          ? "Kolors VTON (Hugging Face GPU)"
          : modalAudit.tryOnSource === "oot-diffusion"
            ? "OOTDiffusion (Hugging Face GPU)"
            : "Komposit Kanvas Berlapis";

    return {
      modalAudit,
      modalLook,
      isModalLoading,
      modalQueuePos,
      modalItems,
      sourceBadgeLabel,
      originalPhotoUrl: photoSession.preprocessed.dataUrl,
    };
  }, [
    lightboxTarget,
    photoSession,
    geminiTryOnCache,
    loadingTryOnMap,
    queuedTryOnMap,
  ]);

  const handleDownloadLightboxResult = useCallback(() => {
    if (!activeLightboxData) return;
    const src = activeLightboxData.modalAudit.compositeImageUrl;
    if (!src) return;
    const ext = src.startsWith("data:image/png")
      ? "png"
      : src.startsWith("data:image/webp")
        ? "webp"
        : "jpg";
    const link = document.createElement("a");
    if (!src.startsWith("data:")) {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
    link.download = `wearwise-hasil-ai-look-${activeLightboxData.modalLook.peringkat}-skor-${activeLightboxData.modalLook.skor}.${ext}`;
    link.href = src;
    link.click();
  }, [activeLightboxData]);

  const activeAuditEntry = useMemo(() => {
    if (
      !photoSession ||
      !activeAuditedLook ||
      activeAuditedLook.photoKey !== photoSession.preprocessed.photoKey
    ) {
      return null;
    }
    const result = geminiTryOnCache[activeAuditedLook.cacheKey];
    if (!result) return null;
    return {
      ...activeAuditedLook,
      result,
      compareMode: cardCompareModes[activeAuditedLook.cacheKey] ?? "ai",
    };
  }, [photoSession, activeAuditedLook, geminiTryOnCache, cardCompareModes]);

  // Compute default #1 combination from wardrobe when user hasn't picked from AI Stylist yet
  const defaultBaseSlots = useMemo(() => {
    const map: Record<GarmentCategory, GarmentItem | null> = {
      Atasan: null,
      Bawahan: null,
      Outer: null,
      "Alas Kaki": null,
      Aksesoris: null,
    };

    if (selectedOutfit) {
      for (const slot of selectedOutfit.slots) {
        const liveMatch =
          items.find((i) => i.id === slot.item.id) ?? slot.item;
        map[slot.peran] = liveMatch;
      }
      return {
        slots: map,
        sumberLabel: ` Pilihan #${selectedOutfit.peringkat} AI Stylist (${selectedOutfit.acara})`,
        skorAwal: selectedOutfit.skor,
      };
    }

    const defaultCtx = parseStylistPrompt(
      "Presentasi kuliah pagi, cuaca mendung, gaya smart casual, tanpa belanja",
      cuacaAktif
    );
    const solved = solveOutfits(defaultCtx, items);
    if (solved.solusi.length > 0) {
      const top1 = solved.solusi[0];
      for (const s of top1.slots) {
        map[s.peran] = s.item;
      }
      return {
        slots: map,
        sumberLabel: "Kombinasi #1 Default Lemari Digital",
        skorAwal: top1.skor,
      };
    }

    // Fallback direct first item per category
    map.Atasan = items.find((i) => i.kategori === "Atasan") ?? null;
    map.Bawahan = items.find((i) => i.kategori === "Bawahan") ?? null;
    map["Alas Kaki"] = items.find((i) => i.kategori === "Alas Kaki") ?? null;
    map.Outer =
      cuacaAktif !== "Cerah"
        ? items.find((i) => i.kategori === "Outer") ?? null
        : null;
    map.Aksesoris =
      cuacaAktif === "Cerah"
        ? items.find((i) => i.kategori === "Aksesoris") ?? null
        : null;

    return {
      slots: map,
      sumberLabel: "Susunan Dasar Lemari Digital",
      skorAwal: null,
    };
  }, [selectedOutfit, items, cuacaAktif]);

  // Final resolved slots combining base outfit + live user swaps
  const activeSlots: Record<GarmentCategory, GarmentItem | null> =
    useMemo(() => {
      const resolved = { ...defaultBaseSlots.slots };
      for (const { kategori } of SLOT_ORDER) {
        if (Object.prototype.hasOwnProperty.call(activeOverrides, kategori)) {
          const overrideId = activeOverrides[kategori];
          if (overrideId === null) {
            resolved[kategori] = null;
          } else if (typeof overrideId === "string") {
            resolved[kategori] =
              items.find((i) => i.id === overrideId) ?? resolved[kategori];
          }
        }
      }
      return resolved;
    }, [defaultBaseSlots.slots, activeOverrides, items]);

  const equippedList = useMemo(
    () =>
      SLOT_ORDER.map((s) => ({
        peran: s.kategori,
        item: activeSlots[s.kategori],
      })).filter((entry): entry is { peran: GarmentCategory; item: GarmentItem } =>
        Boolean(entry.item)
      ),
    [activeSlots]
  );

  const rataFormalitas = useMemo(() => {
    const core = equippedList.filter((e) => e.peran !== "Aksesoris");
    if (core.length === 0) return 0;
    return (
      core.reduce((sum, e) => sum + e.item.formalitas, 0) / core.length
    );
  }, [equippedList]);

  const hasCustomChanges = Object.keys(activeOverrides).length > 0;

  // Build a deck of valid outfit combinations from the wardrobe for AR gesture cycling
  const arOutfitDeck = useMemo(() => {
    const deck: {
      judul: string;
      skor: number;
      slots: Partial<Record<GarmentCategory, string | null>>;
    }[] = [];
    const seenKeys = new Set<string>();

    if (selectedOutfit) {
      const map: Partial<Record<GarmentCategory, string | null>> = {
        Atasan: null,
        Bawahan: null,
        Outer: null,
        "Alas Kaki": null,
        Aksesoris: null,
      };
      for (const s of selectedOutfit.slots) {
        map[s.peran] = s.item.id;
      }
      const sig = `${map.Atasan}|${map.Bawahan}|${map.Outer}`;
      seenKeys.add(sig);
      deck.push({
        judul: `${selectedOutfit.acara} (#${selectedOutfit.peringkat})`,
        skor: selectedOutfit.skor,
        slots: map,
      });
    }

    const prompts = [
      {
        label: "Smart Casual Kuliah",
        text: "Presentasi kuliah pagi, cuaca mendung, gaya smart casual, tanpa belanja",
      },
      {
        label: "Kasual Streetwear Cerah",
        text: "Hangout santai siang terik, gaya kasual streetwear",
      },
      {
        label: "Gaya Harian Hujan",
        text: "Kuliah pagi cuaca hujan, gaya kasual",
      },
    ];

    for (const p of prompts) {
      const ctx = parseStylistPrompt(p.text, cuacaAktif);
      const res = solveOutfits(ctx, items);
      for (const sol of res.solusi) {
        const sig = `${sol.atasan.id}|${sol.bawahan.id}|${sol.outer?.id ?? null}`;
        if (seenKeys.has(sig)) continue;
        seenKeys.add(sig);
        deck.push({
          judul: p.label,
          skor: sol.skor,
          slots: {
            Atasan: sol.atasan.id,
            Bawahan: sol.bawahan.id,
            Outer: sol.outer?.id ?? null,
            "Alas Kaki": sol.alasKaki?.id ?? null,
            Aksesoris: sol.aksesoris?.id ?? null,
          },
        });
      }
    }

    return deck;
  }, [selectedOutfit, items, cuacaAktif]);

  const activeArEntry =
    arOutfitDeck.length > 0
      ? arOutfitDeck[arComboCursor % arOutfitDeck.length]
      : null;

  const handleCycleNextOutfit = useCallback(() => {
    if (arOutfitDeck.length === 0) return;
    setArComboCursor((prev) => {
      const nextIdx = (prev + 1) % arOutfitDeck.length;
      const chosen = arOutfitDeck[nextIdx];
      setOverrideState({
        key: baseKey,
        map: { ...chosen.slots },
      });
      return nextIdx;
    });
  }, [arOutfitDeck, baseKey]);

  const handleApplyFullBodyLook = useCallback(
    (lookSlots: Partial<Record<GarmentCategory, string | null>>) => {
      setOverrideState({
        key: baseKey,
        map: { ...lookSlots },
      });
      setToastMsg("Look terpilih diterapkan ke slot Studio!");
      setTimeout(() => setToastMsg(null), 3000);
    },
    [baseKey]
  );

  const handleSwapSlot = (
    kategori: GarmentCategory,
    itemId: string | null
  ) => {
    setOverrideState((prev) => {
      const currentMap = prev.key === baseKey ? prev.map : {};
      return {
        key: baseKey,
        map: {
          ...currentMap,
          [kategori]: itemId,
        },
      };
    });
  };

  const handleResetOverrides = () => {
    setOverrideState({ key: baseKey, map: {} });
    showToast("Susunan pakaian dikembalikan ke kombinasi awal.");
  };

  const handleLockCustomOutfit = () => {
    setSelectedOutfit({
      id: `studio-custom-${equippedList.map((e) => e.item.id).join("-")}`,
      peringkat: selectedOutfit?.peringkat ?? 1,
      skor: selectedOutfit?.skor ?? 90,
      subSkor: selectedOutfit?.subSkor ?? {
        C: 0.9,
        D: 0.9,
        W: 0.9,
        P: 0.9,
        R: 1,
      },
      slots: equippedList,
      rataFormalitas: Math.round(rataFormalitas * 100) / 100,
      acara: selectedOutfit?.acara ?? "Padu Padan Kustom 3D Studio",
      gaya: selectedOutfit?.gaya ?? "Kustom",
      cuacaTarget: cuacaAktif,
      penjelasan: [
        "Disusun dan diverifikasi secara visual melalui manekin 3D Studio.",
      ],
      mode: "pakai-langsung",
      promptAsli: selectedOutfit?.promptAsli ?? "Kustomisasi 3D Studio",
      createdAt: new Date().toISOString(),
    });
    setOverrideState({
      key: `studio-custom-${equippedList.map((e) => e.item.id).join("-")}`,
      map: {},
    });
    showToast("Kombinasi outfit kustom berhasil dikunci sebagai pilihan aktif!");
  };

  return (
    <section className="space-y-6">
      {/* Toast Notification */}
      {toastMsg && (
        <div
          role="status"
          className="fixed bottom-20 md:bottom-6 right-4 left-4 sm:left-auto sm:max-w-md z-40 flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-[#0F5132] text-white text-xs sm:text-sm font-semibold shadow-lg"
        >
          <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Studio Header Card */}
      <div className="bg-[#FFFFFF] rounded-3xl border border-[#E2E8F0] p-5 sm:p-7 shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#0F5132]/10 text-[#0F5132] text-xs font-bold">
                <Box className="w-3.5 h-3.5 text-[#10B981]" />
                3D Virtual Fitting & Traceable Collage
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-xs font-semibold text-slate-600">
                Sumber: {defaultBaseSlots.sumberLabel}
              </span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
              Studio Visualisasi Proporsi & Warna
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Putar avatar 360° untuk memeriksa keserasian warna dan lapisan pakaian, beralih ke{" "}
              <strong className="text-[#0F172A]">Kolase 2D</strong> sebagai bukti keterlacakan item asli, atau ganti slot pakaian secara langsung di panel kanan.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab("stylist")}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#F8FAFC] hover:bg-slate-100 border border-[#E2E8F0] text-xs sm:text-sm font-semibold text-slate-700 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Kembali ke AI Stylist</span>
            </button>

            {hasCustomChanges && (
              <button
                type="button"
                onClick={handleLockCustomOutfit}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0F5132] hover:bg-[#0c4128] text-white text-xs sm:text-sm font-bold shadow-xs transition-colors cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4 text-[#10B981]" />
                <span>Simpan Kombinasi Ini</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* MAIN STUDIO WORKSPACE: LEFT VIEWER (3D / 2D) + RIGHT LIVE SLOT SWAPPER */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN: 3D CANVAS / 2D COLLAGE STAGE */}
        <div className="lg:col-span-7 bg-[#FFFFFF] rounded-3xl border border-[#E2E8F0] overflow-hidden shadow-[0_1px_3px_rgba(15,23,42,0.03)] flex flex-col">
          {/* Top Stage Control Bar */}
          <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2E8F0] bg-[#FFFFFF] flex flex-wrap items-center justify-between gap-3">
            {/* Switch Mode: Avatar 3D vs Kolase 2D vs AR Mirror */}
            <div className="inline-flex flex-wrap items-center p-1 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] gap-0.5">
              <button
                type="button"
                onClick={() => setViewMode("3d")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  viewMode === "3d"
                    ? "bg-[#0F5132] text-white shadow-2xs"
                    : "text-slate-600 hover:text-[#0F172A]"
                }`}
              >
                <Box className="w-3.5 h-3.5" />
                <span>Avatar 3D</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("2d")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  viewMode === "2d"
                    ? "bg-[#0F5132] text-white shadow-2xs"
                    : "text-slate-600 hover:text-[#0F172A]"
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Kolase 2D</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("ar")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  viewMode === "ar"
                    ? "bg-[#0F5132] text-white shadow-2xs"
                    : "text-slate-600 hover:text-[#0F172A]"
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                <span>AR Mirror (Kamera)</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("photo")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  viewMode === "photo"
                    ? "bg-[#0F5132] text-white shadow-2xs"
                    : "text-slate-600 hover:text-[#0F172A]"
                }`}
              >
                <ImageUp className="w-3.5 h-3.5" />
                <span>Unggah Foto Full-Body</span>
              </button>
            </div>

            {/* Mode-Specific Right Controls */}
            {viewMode === "3d" ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAutoRotate((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                    autoRotate
                      ? "bg-[#ECFDF5] border-[#10B981] text-[#0F5132]"
                      : "bg-[#F8FAFC] border-[#E2E8F0] text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {autoRotate ? (
                    <Pause className="w-3.5 h-3.5" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                  <span>Putar 360°</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setLightingMode((prev) =>
                      prev === "terang" ? "hangat" : "terang"
                    )
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                    lightingMode === "hangat"
                      ? "bg-[#F59E0B]/15 border-[#F59E0B]/40 text-amber-950"
                      : "bg-[#F8FAFC] border-[#E2E8F0] text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <Sun
                    className={`w-3.5 h-3.5 ${
                      lightingMode === "hangat"
                        ? "text-[#F59E0B]"
                        : "text-slate-500"
                    }`}
                  />
                  <span>
                    {lightingMode === "hangat"
                      ? "Cahaya Hangat"
                      : "Cahaya Studio"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setResetTrigger((c) => c + 1)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F8FAFC] hover:bg-slate-100 border border-[#E2E8F0] text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Kamera</span>
                </button>
              </div>
            ) : viewMode === "ar" ? (
              <button
                type="button"
                onClick={handleCycleNextOutfit}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#ECFDF5] hover:bg-[#10B981]/20 border border-[#10B981]/40 text-xs font-bold text-[#0F5132] transition-colors cursor-pointer"
              >
                <SkipForward className="w-3.5 h-3.5" />
                <span>Ganti Outfit Berikutnya</span>
              </button>
            ) : viewMode === "photo" ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#ECFDF5] border border-[#10B981]/30 text-[11px] font-bold text-[#0F5132]">
                <Sparkles className="w-3.5 h-3.5 text-[#10B981]" />
                MediaPipe 5-Look + Gemini AI
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#ECFDF5] border border-[#10B981]/30 text-[11px] font-bold text-[#0F5132]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#10B981]" />
                Mode Bukti Keterlacakan Item
              </span>
            )}
          </div>

          {/* Silhouette & Posture Generic Proportion Controls (3D Mode) */}
          {viewMode === "3d" && (
            <div className="px-4 sm:px-5 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                {/* Siluet Selector */}
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Siluet:
                  </span>
                  <div className="inline-flex items-center p-0.5 rounded-xl bg-white border border-[#E2E8F0]">
                    {(["Pria", "Wanita"] as AvatarSilhouette[]).map((opsi) => {
                      const active = siluet === opsi;
                      return (
                        <button
                          key={opsi}
                          type="button"
                          onClick={() => setSiluet(opsi)}
                          className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                            active
                              ? "bg-[#0F5132] text-white shadow-2xs"
                              : "text-slate-600 hover:text-[#0F172A]"
                          }`}
                        >
                          {opsi}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Postur Selector */}
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Postur:
                  </span>
                  <div className="inline-flex items-center p-0.5 rounded-xl bg-white border border-[#E2E8F0]">
                    {(
                      ["Ramping", "Proporsional", "Berisi"] as AvatarPosture[]
                    ).map((opsi) => {
                      const active = postur === opsi;
                      return (
                        <button
                          key={opsi}
                          type="button"
                          onClick={() => setPostur(opsi)}
                          className={`px-2.5 sm:px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                            active
                              ? "bg-[#0F5132] text-white shadow-2xs"
                              : "text-slate-600 hover:text-[#0F172A]"
                          }`}
                        >
                          {opsi}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-slate-500 leading-snug">
                  Visualisasi proporsi generik untuk padu padan warna &amp; siluet (bukan pemindaian ukuran tubuh)
                </p>
                <span className="px-2.5 py-0.5 rounded-full bg-white border border-[#E2E8F0] text-[10px] font-bold text-[#0F5132]">
                  {bodyProfile.tbCm}cm / {bodyProfile.bbKg}kg • Size{" "}
                  {bodyProfile.size}
                </span>
              </div>
            </div>
          )}

          {/* Stage Viewport */}
          {viewMode === "3d" ? (
            <div className="relative h-[460px] sm:h-[540px] w-full bg-[#E5E7EB]">
              <WebGLErrorBoundary onFallback2D={() => setViewMode("2d")}>
                <Avatar3DScene
                  atasan={activeSlots.Atasan}
                  bawahan={activeSlots.Bawahan}
                  outer={activeSlots.Outer}
                  alasKaki={activeSlots["Alas Kaki"]}
                  aksesoris={activeSlots.Aksesoris}
                  siluet={siluet}
                  postur={postur}
                  customWidthScale={bodyProfile.widthScale}
                  customLengthScale={bodyProfile.lengthScale}
                  lightingMode={lightingMode}
                  autoRotate={autoRotate}
                  resetTrigger={resetTrigger}
                />
              </WebGLErrorBoundary>

              {/* Floating Bottom Gesture Hint */}
              <div className="pointer-events-none absolute bottom-3 inset-x-3 flex items-center justify-between gap-2">
                <span className="px-3 py-1.5 rounded-full bg-white/90 backdrop-blur-xs border border-[#E2E8F0] text-[11px] font-medium text-slate-600 shadow-2xs">
                  Geser untuk putar 360° • Gulir/cubit untuk zoom
                </span>
                <span className="px-3 py-1.5 rounded-full bg-[#0F5132]/90 text-white text-[11px] font-bold shadow-2xs">
                  Size {bodyProfile.size} • Formalitas {rataFormalitas.toFixed(1)}/5
                </span>
              </div>
            </div>
          ) : viewMode === "ar" ? (
            <ARMirrorStage
              atasan={activeSlots.Atasan}
              outer={activeSlots.Outer}
              bawahan={activeSlots.Bawahan}
              alasKaki={activeSlots["Alas Kaki"]}
              aksesoris={activeSlots.Aksesoris}
              tbCm={tbCm}
              bbKg={bbKg}
              onUpdateBodyProfile={handleUpdateBodyProfile}
              outfitTitle={
                activeArEntry?.judul ??
                selectedOutfit?.acara ??
                "Padu Padan Lemari Digital"
              }
              outfitScore={
                activeArEntry?.skor ??
                selectedOutfit?.skor ??
                defaultBaseSlots.skorAwal ??
                90
              }
              outfitIndexLabel={
                arOutfitDeck.length > 0
                  ? `Kombinasi #${(arComboCursor % arOutfitDeck.length) + 1}/${
                      arOutfitDeck.length
                    }`
                  : "Outfit Aktif"
              }
              onCycleNextOutfit={handleCycleNextOutfit}
              onFallback3D={() => setViewMode("3d")}
              onFallback2D={() => setViewMode("2d")}
            />
          ) : viewMode === "photo" ? (
            <div className="space-y-0">
              {latestTryOnError && (
                <div className="px-5 pt-4 bg-[#F8FAFC]">
                  <div
                    role="alert"
                    className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs text-rose-900 flex items-start gap-2.5 shadow-2xs"
                  >
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="font-bold text-rose-950">
                        Detail Kendala Gemini API
                      </p>
                      <p className="break-words leading-relaxed font-mono text-[11px] text-rose-800">
                        {latestTryOnError}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <FullBodyPhotoStage
                items={items}
                cuacaAktif={cuacaAktif}
                curatedLooks={fiveCuratedLooks}
                tbCm={tbCm}
                bbKg={bbKg}
                recommendedSize={bodyProfile.size}
                onUpdateBodyProfile={handleUpdateBodyProfile}
                onApplyLook={handleApplyFullBodyLook}
                photoSession={photoSession}
                onPhotoSessionChange={handlePhotoSessionChange}
                geminiTryOnCache={geminiTryOnCache}
                cardCompareModes={cardCompareModes}
                onChangeCardCompareMode={handleChangeCardCompareMode}
                loadingTryOnMap={loadingTryOnMap}
                queuedTryOnMap={queuedTryOnMap}
                tryOnErrorMap={tryOnErrorMap}
                onRenderGeminiLook={handleRenderGeminiLook}
                batchProgress={batchProgress}
                onGenerateAllLooks={handleGenerateAllFiveLooks}
                autoRenderOnUpload={autoRenderOnUpload}
                onAutoRenderOnUploadChange={setAutoRenderOnUpload}
                onOpenLightbox={handleOpenLightbox}
              />
            </div>
          ) : (
            /* FALLBACK WAJIB: MODE KOLASE 2D (TRACEABLE GARMENT CARDS) */
            <div className="p-5 sm:p-6 bg-[#F8FAFC] min-h-[460px] flex flex-col justify-between gap-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3.5">
                {equippedList.map(({ peran, item }) => {
                  const colorName = getColorNameFromHex(
                    item.warnaHex,
                    item.warnaNama
                  );
                  const cocokCuaca = isItemWeatherCompatible(item, cuacaAktif);

                  return (
                    <div
                      key={`collage-${peran}-${item.id}`}
                      className="bg-white rounded-2xl border border-[#E2E8F0] p-4 flex flex-col justify-between gap-3 shadow-2xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2 py-0.5 rounded-md bg-[#0F5132]/10 text-[#0F5132] text-[10px] font-bold uppercase">
                          {peran}
                        </span>
                        <span
                          title={item.id}
                          className="max-w-[4.8rem] truncate text-[10px] font-mono text-slate-400"
                        >
                          {item.id.slice(0, 8)}
                        </span>
                      </div>

                      <div className="h-28 flex items-center justify-center bg-[#F8FAFC] rounded-xl p-2 border border-[#E2E8F0]/70">
                        {item.fotoUrl && item.gunakanFotoAsli ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={item.fotoUrl}
                            alt={item.nama}
                            className="max-w-full max-h-full object-contain rounded-lg"
                          />
                        ) : (
                          <GarmentIllustration
                            kategori={item.kategori}
                            warnaHex={item.warnaHex}
                            motif={item.motif}
                            nama={item.nama}
                          />
                        )}
                      </div>

                      <div className="space-y-1">
                        <p
                          title={item.nama}
                          className="text-xs sm:text-sm font-bold text-[#0F172A] truncate"
                        >
                          {item.nama}
                        </p>
                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                          <span className="inline-flex items-center gap-1.5 truncate">
                            <span
                              className="w-2.5 h-2.5 rounded-full border border-slate-300 shrink-0"
                              style={{ backgroundColor: item.warnaHex }}
                            />
                            <span className="truncate">{colorName}</span>
                          </span>
                          <span className="font-semibold text-[#0F172A] shrink-0">
                            {item.formalitas}/5
                          </span>
                        </div>
                        <span
                          className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                            cocokCuaca
                              ? "bg-[#ECFDF5] text-[#0F5132]"
                              : "bg-amber-50 text-amber-800"
                          }`}
                        >
                          {cocokCuaca
                            ? `• Cocok ${cuacaAktif}`
                            : `• Kurang Pas (${cuacaAktif})`}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="p-3.5 rounded-2xl bg-white border border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600">
                <span>
                  Kolase 2D menampilkan{" "}
                  <strong className="text-[#0F172A]">
                    {equippedList.length} item terverifikasi
                  </strong>{" "}
                  langsung dari basis data Lemari Digital Anda.
                </span>
                <button
                  type="button"
                  onClick={() => setViewMode("3d")}
                  className="text-xs font-bold text-[#0F5132] hover:underline shrink-0 cursor-pointer"
                >
                  Tampilkan Kembali di Avatar 3D →
                </button>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: REAL-TIME GARMENT SLOT SWAPPER PANEL + ACTIVE AI VERDICT */}
        <div className="lg:col-span-5 bg-[#FFFFFF] rounded-3xl border border-[#E2E8F0] p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-4">
          {viewMode === "photo" && activeAuditEntry && (
            <div className="rounded-2xl bg-gradient-to-br from-[#ECFDF5] via-[#F8FAFC] to-white border border-[#10B981]/35 p-4 space-y-3 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#0F5132] text-white text-[11px] font-bold">
                  <Sparkles className="w-3 h-3 text-[#10B981]" />
                  <span>Audit AI Stylist</span>
                </span>
                <span className="px-2.5 py-1 rounded-full bg-white border border-[#10B981]/35 text-xs font-extrabold text-[#0F5132]">
                  Skor Fit: {activeAuditEntry.result.fitScore}/100
                </span>
              </div>

              <div className="flex items-start gap-3">
                <button
                  type="button"
                  onClick={() => {
                    const matchedLook = fiveCuratedLooks.find(
                      (l) => l.id === activeAuditEntry.lookId
                    );
                    if (matchedLook) {
                      handleOpenLightbox(
                        matchedLook,
                        activeAuditEntry.cacheKey
                      );
                    }
                  }}
                  title="Klik untuk membuka perbandingan Foto Asli vs. Hasil AI"
                  className="group relative w-20 h-28 rounded-xl overflow-hidden border border-[#E2E8F0] bg-slate-100 shrink-0 cursor-zoom-in"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={
                      activeAuditEntry.compareMode === "ai"
                        ? activeAuditEntry.result.compositeImageUrl
                        : (photoSession?.preprocessed.dataUrl ??
                          activeAuditEntry.result.compositeImageUrl)
                    }
                    alt={`Hasil Gemini AI - Look #${activeAuditEntry.peringkat}`}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                  />
                  <span className="absolute bottom-1 inset-x-1 py-0.5 rounded bg-slate-900/75 text-[9px] font-bold text-white text-center">
                    Asli vs. AI
                  </span>
                </button>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-xs font-bold text-[#0F172A] truncate">
                    Look #{activeAuditEntry.peringkat} •{" "}
                    {activeAuditEntry.lookJudul}
                  </p>
                  <p className="text-xs text-[#0F172A] leading-relaxed">
                    {activeAuditEntry.result.stylingVerdict}
                  </p>
                  {activeAuditEntry.result.tryOnStatusNote && (
                    <p
                      className={`text-[11px] leading-snug rounded-lg px-2 py-1 ${
                        activeAuditEntry.result.generatedImageUrl
                          ? "bg-[#0F5132]/5 text-[#0F5132]"
                          : "bg-amber-50 text-amber-800"
                      }`}
                    >
                      {activeAuditEntry.result.tryOnStatusNote}
                    </p>
                  )}
                  <p className="text-[11px] text-slate-600 leading-snug">
                    <strong className="text-[#0F5132]">Pencahayaan:</strong>{" "}
                    {activeAuditEntry.result.lightingFilter} •{" "}
                    <strong className="text-[#0F5132]">Jatuh Kain:</strong>{" "}
                    {activeAuditEntry.result.fabricDrapeNote}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex flex-1 min-w-[12rem] items-center p-0.5 rounded-xl bg-white border border-[#E2E8F0]">
                  <button
                    type="button"
                    onClick={() =>
                      handleChangeCardCompareMode(
                        activeAuditEntry.cacheKey,
                        "ai"
                      )
                    }
                    className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                      activeAuditEntry.compareMode === "ai"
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
                      handleChangeCardCompareMode(
                        activeAuditEntry.cacheKey,
                        "original"
                      )
                    }
                    className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                      activeAuditEntry.compareMode === "original"
                        ? "bg-[#0F5132] text-white shadow-2xs"
                        : "text-slate-600 hover:text-[#0F172A]"
                    }`}
                  >
                    <ImageUp className="w-3 h-3" />
                    <span>Foto Asli</span>
                  </button>
                </div>

                {activeAuditEntry.result.isFallback && (
                  <button
                    type="button"
                    onClick={() => {
                      const matchedLook = fiveCuratedLooks.find(
                        (l) => l.id === activeAuditEntry.lookId
                      );
                      if (matchedLook) {
                        handleRenderGeminiLook(matchedLook, {
                          forceRetry: true,
                        });
                      }
                    }}
                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 text-[11px] font-bold shadow-2xs cursor-pointer shrink-0"
                  >
                    <span>🔄 Ulangi Render</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    const activeSrc =
                      activeAuditEntry.compareMode === "ai"
                        ? activeAuditEntry.result.compositeImageUrl
                        : (photoSession?.preprocessed.dataUrl ??
                          activeAuditEntry.result.compositeImageUrl);
                    if (!activeSrc) return;
                    const ext = activeSrc.startsWith("data:image/png")
                      ? "png"
                      : activeSrc.startsWith("data:image/webp")
                        ? "webp"
                        : "jpg";
                    const link = document.createElement("a");
                    if (!activeSrc.startsWith("data:")) {
                      link.target = "_blank";
                      link.rel = "noopener noreferrer";
                    }
                    link.download = `wearwise-${
                      activeAuditEntry.compareMode === "ai"
                        ? "realistis-ai"
                        : "foto-asli"
                    }-look-${activeAuditEntry.peringkat}.${ext}`;
                    link.href = activeSrc;
                    link.click();
                  }}
                  title="Unduh gambar try-on"
                  className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-[#E2E8F0] text-[#0F5132] text-[11px] font-bold shadow-2xs cursor-pointer shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh</span>
                </button>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E2E8F0]">
            <div>
              <h2 className="text-base font-bold text-[#0F172A] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#10B981]" />
                <span>Panel Ganti Item Langsung</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Klik slot di bawah untuk mengganti pakaian pada avatar secara real-time.
              </p>
            </div>

            {hasCustomChanges && (
              <button
                type="button"
                onClick={handleResetOverrides}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#F8FAFC] hover:bg-slate-100 border border-[#E2E8F0] text-xs font-semibold text-slate-600 shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            )}
          </div>

          {/* 5 Interactive Outfit Slots */}
          <div className="space-y-2.5">
            {SLOT_ORDER.map(({ kategori, wajib, deskripsi }) => {
              const currentItem = activeSlots[kategori];
              const headerPhotoUrl = getGarmentPhotoUrl(currentItem);
              const categoryOptions = items.filter(
                (i) => i.kategori === kategori
              );
              const isExpanded = expandedCategory === kategori;

              return (
                <div
                  key={kategori}
                  className={`rounded-2xl border transition-all overflow-hidden ${
                    isExpanded
                      ? "border-[#0F5132] bg-[#F8FAFC]/60"
                      : "border-[#E2E8F0] bg-white"
                  }`}
                >
                  {/* Slot Header Row */}
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedCategory((prev) =>
                        prev === kategori ? null : kategori
                      )
                    }
                    className="w-full p-3.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-[#F8FAFC] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-12 h-12 rounded-xl border border-[#E2E8F0] overflow-hidden flex items-center justify-center shrink-0 ${
                          headerPhotoUrl ? "bg-white" : "bg-[#F8FAFC] p-1.5"
                        }`}
                      >
                        {currentItem ? (
                          headerPhotoUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={headerPhotoUrl}
                              alt={currentItem.nama}
                              className="w-full h-full object-contain bg-white p-1"
                            />
                          ) : (
                            <GarmentIllustration
                              kategori={currentItem.kategori}
                              warnaHex={currentItem.warnaHex}
                              motif={currentItem.motif}
                              nama={currentItem.nama}
                            />
                          )
                        ) : (
                          <span className="text-[10px] font-semibold text-slate-400 text-center leading-tight">
                            Kosong
                          </span>
                        )}
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-[#0F5132]">
                            {kategori}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            ({categoryOptions.length} di lemari)
                          </span>
                        </div>
                        <p className="text-sm font-bold text-[#0F172A] truncate">
                          {currentItem
                            ? currentItem.nama
                            : `Tidak Memakai ${kategori}`}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {currentItem
                            ? `${
                                FORMALITY_LABELS[currentItem.formalitas]
                              } (${currentItem.formalitas}/5) • ${
                                currentItem.motif
                              }`
                            : deskripsi}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 text-slate-400">
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4 text-[#0F5132]" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </div>
                  </button>

                  {/* Expanded Wardrobe Picker for This Slot */}
                  {isExpanded && (
                    <div className="px-3.5 pb-3.5 pt-2 border-t border-[#E2E8F0] bg-white space-y-2">
                      {!wajib && (
                        <button
                          type="button"
                          onClick={() => handleSwapSlot(kategori, null)}
                          className={`w-full py-2 px-3 rounded-xl border text-xs font-semibold text-left flex items-center justify-between cursor-pointer transition-colors ${
                            currentItem === null
                              ? "bg-[#0F5132] text-white border-[#0F5132]"
                              : "bg-[#F8FAFC] text-slate-600 border-[#E2E8F0] hover:bg-slate-100"
                          }`}
                        >
                          <span>Tanpa {kategori} (Lepas Lapisan)</span>
                          {currentItem === null && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981]" />
                          )}
                        </button>
                      )}

                      {categoryOptions.length === 0 ? (
                        <p className="text-xs text-slate-500 py-2 text-center">
                          Belum ada item {kategori} di Lemari Digital.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {categoryOptions.map((opt) => {
                            const isEquipped = currentItem?.id === opt.id;
                            const photoUrl = getGarmentPhotoUrl(opt);
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => handleSwapSlot(kategori, opt.id)}
                                className={`flex items-center gap-2.5 p-2 rounded-xl border text-left transition-all cursor-pointer ${
                                  isEquipped
                                    ? "bg-[#ECFDF5] border-[#10B981] ring-1 ring-[#10B981]/30"
                                    : "bg-[#F8FAFC] hover:bg-white border-[#E2E8F0]"
                                }`}
                              >
                                <div
                                  className={`w-10 h-10 rounded-lg bg-white border border-[#E2E8F0] overflow-hidden shrink-0 flex items-center justify-center ${
                                    photoUrl ? "" : "p-1"
                                  }`}
                                >
                                  {photoUrl ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                      src={photoUrl}
                                      alt={opt.nama}
                                      className="w-full h-full object-contain bg-white p-1"
                                    />
                                  ) : (
                                    <GarmentIllustration
                                      kategori={opt.kategori}
                                      warnaHex={opt.warnaHex}
                                      motif={opt.motif}
                                      nama={opt.nama}
                                    />
                                  )}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-bold text-[#0F172A] truncate">
                                    {opt.nama}
                                  </p>
                                  <div className="flex items-center gap-1.5 text-[10px] text-slate-500 mt-0.5">
                                    <span
                                      className="w-2.5 h-2.5 rounded-full border border-slate-300 shrink-0"
                                      style={{ backgroundColor: opt.warnaHex }}
                                    />
                                    <span>Formalitas {opt.formalitas}/5</span>
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {/* BEFORE VS. AFTER (FOTO ASLI VS. HASIL AI) LIGHTBOX MODAL */}
      {activeLightboxData && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Perbandingan Foto Asli vs. Hasil AI"
          onClick={() => setLightboxTarget(null)}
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
                    <span>Foto Asli vs. Hasil AI</span>
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-white border border-[#E2E8F0] text-[11px] font-bold text-[#0F172A]">
                    Look #{activeLightboxData.modalLook.peringkat} • Skor S:{" "}
                    {activeLightboxData.modalLook.skor}/100
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-[#ECFDF5] border border-[#10B981]/30 text-[11px] font-bold text-[#0F5132]">
                    Skor Fit AI: {activeLightboxData.modalAudit.fitScore}/100
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-[10px] font-semibold text-slate-600">
                    {activeLightboxData.sourceBadgeLabel}
                  </span>
                </div>
                <h3 className="text-sm sm:text-base font-bold text-[#0F172A]">
                  {activeLightboxData.modalLook.judul}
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
                  onClick={() => setLightboxTarget(null)}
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
                        src={activeLightboxData.originalPhotoUrl}
                        alt="Foto Asli Sebelum Virtual Try-On"
                        className="max-w-full max-h-full object-contain rounded-lg"
                      />
                    </div>
                  </div>

                  {/* AFTER: HASIL AI */}
                  <div className="rounded-2xl border border-[#10B981]/45 bg-[#ECFDF5]/30 overflow-hidden flex flex-col">
                    <div className="px-3.5 py-2 border-b border-[#10B981]/30 bg-[#ECFDF5] flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#0F5132]">
                        <Sparkles className="w-3.5 h-3.5 text-[#10B981]" />
                        <span>Hasil AI (Sesudah)</span>
                      </span>
                      <span className="truncate text-[10px] font-semibold text-[#0F5132]">
                        {activeLightboxData.modalAudit.lightingFilter}
                      </span>
                    </div>
                    <div className="relative h-80 sm:h-96 flex items-center justify-center p-2 bg-slate-100">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={activeLightboxData.modalAudit.compositeImageUrl}
                        alt={`Hasil AI Look #${activeLightboxData.modalLook.peringkat}`}
                        className="max-w-full max-h-full object-contain rounded-lg"
                      />
                      {(activeLightboxData.isModalLoading ||
                        activeLightboxData.modalQueuePos > 0) && (
                        <div className="absolute inset-0 bg-slate-900/55 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2 text-white p-4 text-center">
                          <Loader2 className="w-7 h-7 text-[#10B981] animate-spin" />
                          <p className="text-xs font-bold">
                            {activeLightboxData.isModalLoading
                              ? "Merender Ulang Foto Realistis AI..."
                              : `Menunggu Antrean GPU (#${activeLightboxData.modalQueuePos})...`}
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
                    {/* Base Layer: Hasil AI (After) */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={activeLightboxData.modalAudit.compositeImageUrl}
                      alt={`Hasil AI Look #${activeLightboxData.modalLook.peringkat}`}
                      className="absolute inset-0 w-full h-full object-contain"
                    />
                    {/* Clipped Top Layer: Foto Asli (Before) */}
                    <div
                      className="absolute inset-0 overflow-hidden"
                      style={{
                        clipPath: `inset(0 ${100 - lightboxSliderPct}% 0 0)`,
                      }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={activeLightboxData.originalPhotoUrl}
                        alt="Foto Asli Sebelum Virtual Try-On"
                        className="w-full h-full object-contain bg-slate-100"
                      />
                    </div>

                    {/* Divider Line */}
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

              {/* Outfit Layer Chips + Styling Verdict */}
              <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  {activeLightboxData.modalItems.map(({ label, item }) => (
                    <span
                      key={`${label}-${item.id}`}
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
                  {activeLightboxData.modalAudit.stylingVerdict}
                </p>
                <p className="text-[11px] text-slate-600 leading-snug">
                  <strong className="text-[#0F5132]">Jatuh Kain:</strong>{" "}
                  {activeLightboxData.modalAudit.fabricDrapeNote}
                </p>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-4 sm:px-6 py-3.5 border-t border-[#E2E8F0] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={() => setLightboxTarget(null)}
                className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 border border-[#E2E8F0] text-xs font-bold text-slate-700 transition-colors cursor-pointer"
              >
                Tutup
              </button>

              <div className="flex flex-wrap items-center gap-2">
                {activeLightboxData.modalAudit.isFallback && (
                  <button
                    type="button"
                    disabled={
                      activeLightboxData.isModalLoading ||
                      activeLightboxData.modalQueuePos > 0
                    }
                    onClick={() =>
                      handleRenderGeminiLook(activeLightboxData.modalLook, {
                        forceRetry: true,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 disabled:opacity-50 border border-amber-300 text-amber-950 text-xs font-bold transition-colors cursor-pointer"
                  >
                    <span>🔄 Ulangi Render</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleDownloadLightboxResult}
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
    </section>
  );
}
