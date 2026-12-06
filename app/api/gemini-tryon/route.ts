import { deflateSync } from "node:zlib";
import { GoogleGenAI } from "@google/genai";
import { Client, handle_file } from "@gradio/client";

// Vercel Hobby maximum serverless execution limit (prevents 10s timeout during Hugging Face GPU VTON inference).
export const maxDuration = 60;

export interface GeminiTryOnItemPayload {
  category: string;
  name: string;
  color?: string;
  hex?: string;
  pattern?: string;
}

export interface GeminiTryOnBodyProfilePayload {
  tb?: number;
  bb?: number;
  recommendedSize?: string;
}

export interface TryOnPoseLandmarkPayload {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
}

export interface GeminiTryOnRequestPayload {
  imageBase64?: string;
  mimeType?: string;
  /** Clean white-background full-outfit flat-lay collage (Upper: Outer/Top, Lower: Pants/Bottom). */
  garmentImageBase64?: string;
  garmentMimeType?: string;
  /** Confirms client rendered the combined multi-layer Outer + Top + Pants studio collage. */
  garmentIsMultiLayer?: boolean;
  /** Confirms client rendered the combined Upper (Outer/Top) + Lower (Pants) studio collage. */
  garmentIsFullOutfitCollage?: boolean;
  /** Rich English outfit description for VTON models that accept text conditioning. */
  garmentDescription?: string;
  items?: GeminiTryOnItemPayload[];
  /** Normalized 33 MediaPipe PoseLandmarker points for perspective-aligned Shoes & Eyewear integration. */
  poseLandmarks?: TryOnPoseLandmarkPayload[] | null;
  bodyProfile?: GeminiTryOnBodyProfilePayload;
  tb?: number;
  bb?: number;
  recommendedSize?: string;
}

/** Gemini styling audit (pure JSON analysis). */
export interface GeminiStylingAnalysis {
  fitScore: number;
  lightingFilter: string;
  fabricDrapeNote: string;
  stylingVerdict: string;
}

export type VirtualTryOnSource =
  | "idm-vton"
  | "cat-vton"
  | "kolors-vton"
  | "oot-diffusion";

export interface EyewearOverlayPlacement {
  style: "sunglasses" | "glasses";
  hex: string;
  name: string;
  centerXNorm: number;
  centerYNorm: number;
  eyeSpanNorm: number;
  rollRad: number;
  leftTempleNorm: { x: number; y: number } | null;
  rightTempleNorm: { x: number; y: number } | null;
}

export interface SingleFootOverlayPlacement {
  ankleNorm: { x: number; y: number };
  heelNorm: { x: number; y: number };
  toeNorm: { x: number; y: number };
  shinLengthNorm: number;
  footAngleRad: number;
}

export interface FootwearOverlayPlacement {
  style: "sneakers" | "slides" | "clogs" | "loafers";
  hex: string;
  name: string;
  leftFoot: SingleFootOverlayPlacement | null;
  rightFoot: SingleFootOverlayPlacement | null;
}

export interface HeadToToeOverlaySpec {
  ambientShadowAlpha: number;
  eyewear: EyewearOverlayPlacement | null;
  footwear: FootwearOverlayPlacement | null;
}

export interface GeminiTryOnResponsePayload extends GeminiStylingAnalysis {
  /** Photorealistic full-body try-on image returned by Hugging Face VTON (inlined as data URL). */
  generatedImageUrl: string;
  tryOnSource: VirtualTryOnSource;
  /** Friendly Indonesian status note about which full-body VTON model produced the photo. */
  tryOnStatusNote: string;
  /** Calibrated perspective transforms for MediaPipe-aligned Eyewear & Footwear blending. */
  overlaySpec: HeadToToeOverlaySpec;
}

const VALID_RASTER_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const CATEGORY_DESCRIPTORS: Record<string, string> = {
  Atasan: "Top (Atasan)",
  Bawahan: "Bottom/Pants (Bawahan)",
  Outer: "Outerwear Layer (Outer)",
  "Alas Kaki": "Footwear (Alas Kaki)",
  Aksesoris: "Accessory (Aksesoris)",
};

const PATTERN_DESCRIPTORS: Record<string, string> = {
  Polos: "solid plain (Polos)",
  Garis: "striped (Garis)",
  "Kotak-kotak": "plaid checkered (Kotak-kotak)",
};

const SYSTEM_INSTRUCTION =
  'You are an expert AI fashion stylist and studio lighting analyst. Analyze the user full-body photo, posture, ambient lighting, and the complete head-to-toe outfit (top, outerwear, pants/trousers, footwear, and eyewear/accessories) with their TB (height in cm), BB (weight in kg), and recommendedSize. Return ONLY a pure JSON object matching { "fitScore": number, "lightingFilter": string, "fabricDrapeNote": string, "stylingVerdict": string } without markdown code fences. Rules: fitScore must be an integer from 0 to 100; lightingFilter, fabricDrapeNote, and stylingVerdict must all be written in natural, concise Indonesian.';

const HF_IDM_VTON_SPACE = "yisol/IDM-VTON";
const HF_KOLORS_SPACE = "Kwai-Kolors/Kolors-Virtual-Try-On";
const HF_OOTD_SPACE = "levihsu/OOTDiffusion";

// Safely bounded within Vercel Hobby `maxDuration = 60` seconds.
const GEMINI_TIMEOUT_MS = 22_000;
const HF_IDM_VTON_TIMEOUT_MS = 28_000;
const HF_KOLORS_TIMEOUT_MS = 20_000;
const HF_OOTD_TIMEOUT_MS = 20_000;
const HF_TOTAL_BUDGET_MS = 52_000;

function sanitizeText(input: unknown, maxLen = 80): string {
  if (typeof input !== "string") return "";
  return input.replace(/[\r\n\t]+/g, " ").trim().slice(0, maxLen);
}

function clampScore(value: unknown, fallback = 90): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(100, Math.max(0, Math.round(num)));
}

function clampByte(value: number): number {
  return Math.min(255, Math.max(0, Math.round(value)));
}

function parseHexRgb(
  hex: string | undefined,
  fallback = "#64748B"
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
  return { r: 100, g: 116, b: 139 };
}

function isLightRgb(rgb: { r: number; g: number; b: number }): boolean {
  return 0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b > 160;
}

function stripMarkdownCodeFences(raw: string): string {
  let cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .replace(/```(?:json)?/gi, "")
    .replace(/```/g, "")
    .trim();

  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }
  return cleaned;
}

function formatItemsForPrompt(items: GeminiTryOnItemPayload[]): string {
  return items
    .map((raw) => {
      const categoryKey = sanitizeText(raw.category, 30);
      const categoryLabel =
        CATEGORY_DESCRIPTORS[categoryKey] || categoryKey || "Garment";
      const name = sanitizeText(raw.name, 80) || "Pakaian";
      const colorName = sanitizeText(raw.color, 40);
      const hex = sanitizeText(raw.hex, 16);
      const rawPattern = sanitizeText(raw.pattern, 30) || "Polos";
      const patternLabel = PATTERN_DESCRIPTORS[rawPattern] || rawPattern;

      const colorSummary =
        colorName && hex && colorName.toUpperCase() !== hex.toUpperCase()
          ? `${colorName} (${hex})`
          : colorName || hex || "natural";

      return `${categoryLabel}: ${name} [color: ${colorSummary}, pattern: ${patternLabel}]`;
    })
    .join("; ");
}

// ---------------------------------------------------------------------------
// Outfit inspection, full-outfit studio collage PNG, and Shoes/Glasses specs
// ---------------------------------------------------------------------------

interface CategorizedOutfitItems {
  top: GeminiTryOnItemPayload | null;
  outer: GeminiTryOnItemPayload | null;
  bottom: GeminiTryOnItemPayload | null;
  footwear: GeminiTryOnItemPayload | null;
  accessory: GeminiTryOnItemPayload | null;
}

function inspectOutfitLayers(
  items: GeminiTryOnItemPayload[]
): CategorizedOutfitItems {
  let top: GeminiTryOnItemPayload | null = null;
  let outer: GeminiTryOnItemPayload | null = null;
  let bottom: GeminiTryOnItemPayload | null = null;
  let footwear: GeminiTryOnItemPayload | null = null;
  let accessory: GeminiTryOnItemPayload | null = null;

  for (const item of items) {
    const cat = sanitizeText(item.category, 30).toLowerCase();
    if (!top && (cat === "atasan" || cat.includes("top"))) {
      top = item;
    } else if (!outer && (cat === "outer" || cat.includes("outer"))) {
      outer = item;
    } else if (!bottom && (cat === "bawahan" || cat.includes("bottom"))) {
      bottom = item;
    } else if (
      !footwear &&
      (cat === "alas kaki" || cat.includes("footwear") || cat.includes("shoe"))
    ) {
      footwear = item;
    } else if (
      !accessory &&
      (cat === "aksesoris" || cat.includes("accessor"))
    ) {
      accessory = item;
    }
  }

  return { top, outer, bottom, footwear, accessory };
}

function describeColorInEnglish(
  colorRaw: string | undefined,
  hexRaw: string | undefined
): string {
  const c = (colorRaw || "").toLowerCase();
  if (c.includes("putih gading") || c.includes("ivory")) return "ivory white";
  if (c.includes("putih") || c.includes("white")) return "white";
  if (c.includes("charcoal")) return "charcoal grey";
  if (c.includes("hitam") || c.includes("black")) return "black";
  if (c.includes("abu") || c.includes("slate") || c.includes("grey"))
    return "grey";
  if (c.includes("cream") || c.includes("krem") || c.includes("beige"))
    return "cream";
  if (c.includes("navy") || c.includes("dongker")) return "navy";
  if (c.includes("dark blue") || c.includes("biru tua") || c.includes("denim"))
    return "dark blue";
  if (c.includes("biru") || c.includes("blue")) return "blue";
  if (c.includes("sage")) return "sage green";
  if (c.includes("emerald") || c.includes("hijau") || c.includes("green"))
    return "emerald green";
  if (c.includes("cokelat") || c.includes("coklat") || c.includes("espresso"))
    return "brown";
  if (c.includes("terracotta") || c.includes("bata")) return "terracotta";

  const { r, g, b } = parseHexRgb(hexRaw);
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  if (lum > 225) return "white";
  if (lum < 38) return "black";
  if (Math.abs(r - g) < 18 && Math.abs(g - b) < 18) {
    return lum < 95 ? "charcoal grey" : "grey";
  }
  if (b > r + 35 && b > g + 20) return lum < 85 ? "navy" : "dark blue";
  if (r > b + 28 && g > b + 18) return lum > 185 ? "cream" : "brown";
  return "neutral";
}

function buildFullOutfitDescription(
  items: GeminiTryOnItemPayload[],
  fallbackDescription?: string
): string {
  const { top, outer, bottom } = inspectOutfitLayers(items);
  const pat = (raw?: string) => {
    const p = sanitizeText(raw, 30).toLowerCase();
    if (p.includes("garis")) return "striped ";
    if (p.includes("kotak")) return "plaid checkered ";
    return "";
  };

  const outerPart = outer
    ? (() => {
        const lower = outer.name.toLowerCase();
        const c = describeColorInEnglish(outer.color, outer.hex);
        if (lower.includes("blazer")) return `casual ${pat(outer.pattern)}${c} tailored blazer`;
        if (lower.includes("bomber")) return `${pat(outer.pattern)}${c} bomber jacket`;
        if (lower.includes("hoodie")) return `${pat(outer.pattern)}${c} fleece zip hoodie`;
        if (lower.includes("cardigan") || lower.includes("kardigan"))
          return `${pat(outer.pattern)}${c} knit cardigan`;
        if (lower.includes("denim") || lower.includes("jeans"))
          return `${pat(outer.pattern)}${c} denim trucker jacket`;
        if (lower.includes("rompi") || lower.includes("vest"))
          return `${pat(outer.pattern)}${c} vest`;
        return `${pat(outer.pattern)}${c} outer jacket`;
      })()
    : "";

  const topPart = top
    ? (() => {
        const lower = top.name.toLowerCase();
        const c = describeColorInEnglish(top.color, top.hex);
        if (lower.includes("oxford")) return `${pat(top.pattern)}${c} oxford button-down shirt`;
        if (lower.includes("flanel") || lower.includes("flannel"))
          return `${pat(top.pattern)}${c} flannel button-down shirt`;
        if (lower.includes("kemeja")) return `${pat(top.pattern)}${c} collared button-down shirt`;
        if (lower.includes("polo")) return `${pat(top.pattern)}${c} polo shirt`;
        if (lower.includes("kaos") || lower.includes("t-shirt") || lower.includes("tee"))
          return `${pat(top.pattern)}${c} ${lower.includes("oversized") ? "oversized " : ""}crewneck t-shirt`;
        return `${pat(top.pattern)}${c} shirt`;
      })()
    : "";

  const bottomPart = bottom
    ? (() => {
        const lower = bottom.name.toLowerCase();
        const c = describeColorInEnglish(bottom.color, bottom.hex);
        if (lower.includes("pendek") || lower.includes("short"))
          return `${pat(bottom.pattern)}${c} casual shorts`;
        if (lower.includes("jeans") || lower.includes("denim"))
          return `${pat(bottom.pattern)}${c} denim jeans pants`;
        if (lower.includes("chino")) return `${pat(bottom.pattern)}${c} chino pants`;
        if (lower.includes("kargo") || lower.includes("cargo"))
          return `${pat(bottom.pattern)}${c} cargo pants`;
        if (lower.includes("bahan") || lower.includes("ankle"))
          return `${pat(bottom.pattern)}${c} tailored trousers pants`;
        return `${pat(bottom.pattern)}${c} pants`;
      })()
    : "";

  let desc = "";
  if (outerPart && topPart && bottomPart) {
    desc = `layered outfit featuring an open ${outerPart} worn over a ${topPart}, paired with ${bottomPart}`;
  } else if (topPart && bottomPart) {
    desc = `complete outfit featuring a ${topPart} paired with ${bottomPart}`;
  } else if (outerPart && bottomPart) {
    desc = `complete outfit featuring a ${outerPart} paired with ${bottomPart}`;
  } else if (outerPart && topPart) {
    desc = `layered upper outfit featuring an open ${outerPart} worn over a ${topPart}`;
  } else {
    desc = topPart || outerPart || bottomPart || "";
  }

  return (
    desc.replace(/\s+/g, " ").trim().slice(0, 220) ||
    sanitizeText(fallbackDescription, 200) ||
    "complete smart casual layered outfit with shirt and pants"
  );
}

/**
 * Computes perspective-aligned placement vectors for Eyewear (using MediaPipe eye & ear landmarks)
 * and Footwear (using MediaPipe knee, ankle, heel & foot-index landmarks) + ambient shadow intensity.
 */
function computeHeadToToeOverlaySpec(
  items: GeminiTryOnItemPayload[],
  rawLandmarks: TryOnPoseLandmarkPayload[] | null | undefined,
  lightingFilter: string
): HeadToToeOverlaySpec {
  const lf = lightingFilter.toLowerCase();
  const ambientShadowAlpha =
    lf.includes("terang") || lf.includes("cerah") || lf.includes("siang")
      ? 0.36
      : lf.includes("redup") || lf.includes("lembut")
        ? 0.24
        : 0.3;

  const { footwear, accessory } = inspectOutfitLayers(items);
  const lms = Array.isArray(rawLandmarks) && rawLandmarks.length >= 29 ? rawLandmarks : null;

  const validLm = (idx: number, minVis = 0.32): TryOnPoseLandmarkPayload | null => {
    const pt = lms?.[idx];
    if (!pt) return null;
    if ((pt.visibility ?? 1) < minVis) return null;
    if (pt.x < -0.05 || pt.x > 1.05 || pt.y < -0.05 || pt.y > 1.05) return null;
    return pt;
  };

  // 1. Eyewear (Sunglasses / Glasses) anchored to MediaPipe eye landmarks (2 & 5) + ears (7 & 8)
  let eyewearSpec: EyewearOverlayPlacement | null = null;
  if (accessory) {
    const lowerAcc = accessory.name.toLowerCase();
    const isEyewear =
      lowerAcc.includes("kacamata") ||
      lowerAcc.includes("glasses") ||
      lowerAcc.includes("sunglass") ||
      lowerAcc.includes("eyewear");

    const eyeA = validLm(2, 0.35);
    const eyeB = validLm(5, 0.35);

    if (isEyewear && eyeA && eyeB) {
      // Sort by horizontal image coordinate (`x`) so roll angle is always upright (-45°..+45°)
      const leftScreenEye = eyeA.x <= eyeB.x ? eyeA : eyeB;
      const rightScreenEye = eyeA.x <= eyeB.x ? eyeB : eyeA;
      const dx = rightScreenEye.x - leftScreenEye.x;
      const dy = rightScreenEye.y - leftScreenEye.y;
      const eyeSpanNorm = Math.hypot(dx, dy);

      if (eyeSpanNorm >= 0.014 && eyeSpanNorm <= 0.22) {
        const rawRoll = Math.atan2(dy, dx);
        const rollRad = Math.max(-0.55, Math.min(0.55, rawRoll));
        const nose = validLm(0, 0.3);
        const earA = validLm(7, 0.25);
        const earB = validLm(8, 0.25);
        const leftEar =
          earA && earB ? (earA.x <= earB.x ? earA : earB) : earA ?? earB;
        const rightEar =
          earA && earB ? (earA.x <= earB.x ? earB : earA) : null;

        const midX = (leftScreenEye.x + rightScreenEye.x) / 2;
        const midY = (leftScreenEye.y + rightScreenEye.y) / 2;

        eyewearSpec = {
          style:
            lowerAcc.includes("hitam") ||
            lowerAcc.includes("uv") ||
            lowerAcc.includes("sun")
              ? "sunglasses"
              : "glasses",
          hex: sanitizeText(accessory.hex, 16) || "#0F172A",
          name: sanitizeText(accessory.name, 80),
          centerXNorm: nose ? midX * 0.82 + nose.x * 0.18 : midX,
          centerYNorm: midY + eyeSpanNorm * 0.08,
          eyeSpanNorm,
          rollRad,
          leftTempleNorm: leftEar ? { x: leftEar.x, y: leftEar.y } : null,
          rightTempleNorm: rightEar ? { x: rightEar.x, y: rightEar.y } : null,
        };
      }
    }
  }

  // 2. Footwear (Sneakers / Slides / Clogs) anchored to MediaPipe knee (25,26), ankle (27,28), heel (29,30) & toe (31,32)
  let footwearSpec: FootwearOverlayPlacement | null = null;
  if (footwear) {
    const lowerShoe = footwear.name.toLowerCase();
    const style: FootwearOverlayPlacement["style"] =
      lowerShoe.includes("sandal") || lowerShoe.includes("slide")
        ? "slides"
        : lowerShoe.includes("crocs") || lowerShoe.includes("clog")
          ? "clogs"
          : lowerShoe.includes("pantofel") || lowerShoe.includes("loafer")
            ? "loafers"
            : "sneakers";

    const buildSingleFoot = (
      kneeIdx: number,
      ankleIdx: number,
      heelIdx: number,
      toeIdx: number,
      defaultOutwardSign: number
    ): SingleFootOverlayPlacement | null => {
      const ankle = validLm(ankleIdx, 0.34);
      // Ensure ankles are genuinely in the lower half of a full-body photo (never draw shoes on cropped portraits)
      if (!ankle || ankle.y < 0.54 || ankle.y > 0.985) return null;

      const knee = validLm(kneeIdx, 0.25);
      const shinLengthNorm = knee
        ? Math.max(0.08, Math.hypot(ankle.x - knee.x, ankle.y - knee.y))
        : 0.18;

      const heel = validLm(heelIdx, 0.22) ?? {
        x: ankle.x - defaultOutwardSign * shinLengthNorm * 0.05,
        y: Math.min(0.99, ankle.y + shinLengthNorm * 0.12),
      };
      const toe = validLm(toeIdx, 0.22) ?? {
        x: ankle.x + defaultOutwardSign * shinLengthNorm * 0.14,
        y: Math.min(0.995, ankle.y + shinLengthNorm * 0.2),
      };

      const footAngleRad = Math.atan2(toe.y - heel.y, toe.x - heel.x);

      return {
        ankleNorm: { x: ankle.x, y: ankle.y },
        heelNorm: { x: heel.x, y: heel.y },
        toeNorm: { x: toe.x, y: toe.y },
        shinLengthNorm,
        footAngleRad,
      };
    };

    const ank27 = validLm(27, 0.34);
    const ank28 = validLm(28, 0.34);
    const sign27 = ank27 && ank28 ? (ank27.x <= ank28.x ? -1 : 1) : -1;
    const sign28 = -sign27;

    const leftFoot = buildSingleFoot(25, 27, 29, 31, sign27);
    const rightFoot = buildSingleFoot(26, 28, 30, 32, sign28);

    if (leftFoot || rightFoot) {
      footwearSpec = {
        style,
        hex: sanitizeText(footwear.hex, 16) || "#F8FAFC",
        name: sanitizeText(footwear.name, 80),
        leftFoot,
        rightFoot,
      };
    }
  }

  return {
    ambientShadowAlpha,
    eyewear: eyewearSpec,
    footwear: footwearSpec,
  };
}

// Pure Node.js PNG encoder for server-side Full-Outfit Collage (Upper: Outer/Top, Lower: Pants)
const PNG_CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32Png(typeAscii: string, data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < typeAscii.length; i += 1) {
    c = PNG_CRC_TABLE[(c ^ typeAscii.charCodeAt(i)) & 0xff] ^ (c >>> 8);
  }
  for (let i = 0; i < data.length; i += 1) {
    c = PNG_CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildPngChunk(typeAscii: string, payload: Uint8Array): Buffer {
  const chunk = Buffer.alloc(12 + payload.length);
  chunk.writeUInt32BE(payload.length, 0);
  chunk.write(typeAscii, 4, 4, "ascii");
  Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength).copy(
    chunk,
    8
  );
  chunk.writeUInt32BE(crc32Png(typeAscii, payload), 8 + payload.length);
  return chunk;
}

function encodeRgbBufferToPng(
  width: number,
  height: number,
  rgbPixels: Uint8Array
): Buffer {
  const stride = width * 3;
  const rawScanlines = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    rawScanlines[rowStart] = 0;
    const srcOffset = y * stride;
    rawScanlines.set(
      rgbPixels.subarray(srcOffset, srcOffset + stride),
      rowStart + 1
    );
  }

  const compressed = deflateSync(rawScanlines, { level: 6 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    signature,
    buildPngChunk("IHDR", ihdr),
    buildPngChunk("IDAT", compressed),
    buildPngChunk("IEND", new Uint8Array(0)),
  ]);
}

interface Point2 {
  x: number;
  y: number;
}

function pointInPolygon(px: number, py: number, poly: Point2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-7) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function fillGarmentPolygon(
  pixels: Uint8Array,
  width: number,
  height: number,
  poly: Point2[],
  rgb: { r: number; g: number; b: number },
  pattern?: string,
  outlineScale = 0.72
): void {
  let minX = width - 1;
  let maxX = 0;
  let minY = height - 1;
  let maxY = 0;
  for (const pt of poly) {
    if (pt.x < minX) minX = Math.max(0, Math.floor(pt.x));
    if (pt.x > maxX) maxX = Math.min(width - 1, Math.ceil(pt.x));
    if (pt.y < minY) minY = Math.max(0, Math.floor(pt.y));
    if (pt.y > maxY) maxY = Math.min(height - 1, Math.ceil(pt.y));
  }

  const light = isLightRgb(rgb);
  const pat = sanitizeText(pattern, 30);

  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      if (!pointInPolygon(x + 0.5, y + 0.5, poly)) continue;
      const onBorder =
        !pointInPolygon(x - 1.5, y + 0.5, poly) ||
        !pointInPolygon(x + 1.5, y + 0.5, poly) ||
        !pointInPolygon(x + 0.5, y - 1.5, poly) ||
        !pointInPolygon(x + 0.5, y + 1.5, poly);

      const idx = (y * width + x) * 3;
      if (onBorder) {
        pixels[idx] = clampByte(rgb.r * outlineScale);
        pixels[idx + 1] = clampByte(rgb.g * outlineScale);
        pixels[idx + 2] = clampByte(rgb.b * outlineScale);
      } else {
        let r = rgb.r;
        let g = rgb.g;
        let b = rgb.b;
        if (pat === "Garis" && x % 22 >= 4 && x % 22 < 8) {
          const k = light ? 0.74 : 1.4;
          r = clampByte(r * k);
          g = clampByte(g * k);
          b = clampByte(b * k);
        } else if (
          pat === "Kotak-kotak" &&
          ((x % 28 >= 5 && x % 28 < 9) || (y % 28 >= 5 && y % 28 < 9))
        ) {
          const k = light ? 0.7 : 1.44;
          r = clampByte(r * k);
          g = clampByte(g * k);
          b = clampByte(b * k);
        }
        const u = Math.max(0, Math.min(1, (x - minX) / Math.max(1, maxX - minX)));
        const shade = 1 - 0.11 * Math.pow(Math.abs(u - 0.45) * 2, 1.5);
        pixels[idx] = clampByte(r * shade);
        pixels[idx + 1] = clampByte(g * shade);
        pixels[idx + 2] = clampByte(b * shade);
      }
    }
  }
}

/**
 * Generates a clean white-background (768x1024) Full-Outfit Studio Collage PNG:
 * - Upper Half (y = 58..504): Outer/Top (with Outer visibly layered open over Top when present)
 * - Lower Half (y = 508..966): Full-length Pants/Trousers/Jeans/Shorts
 * Designed specifically for `zhengchong/CatVTON` (`cloth_type: "overall"`).
 */
function generateServerFullOutfitCollagePng(
  items: GeminiTryOnItemPayload[]
): Buffer {
  const width = 768;
  const height = 1024;
  const pixels = new Uint8Array(width * height * 3);
  pixels.fill(255); // Pure #FFFFFF studio background

  const { top, outer, bottom } = inspectOutfitLayers(items);

  // LOWER HALF (y = 508..966): Full-length Pants / Bottom
  if (bottom) {
    const botRgb = parseHexRgb(bottom.hex, "#1D4ED8");
    const isShorts = bottom.name.toLowerCase().includes("pendek");
    const hemY = isShorts ? 742 : 964;
    const bottomPoly: Point2[] = [
      { x: 252, y: 508 },
      { x: 516, y: 508 },
      { x: 540, y: hemY },
      { x: 410, y: hemY },
      { x: 384, y: 632 },
      { x: 358, y: hemY },
      { x: 228, y: hemY },
    ];
    fillGarmentPolygon(
      pixels,
      width,
      height,
      bottomPoly,
      botRgb,
      bottom.pattern,
      0.68
    );
  }

  // UPPER HALF (y = 64..504): Inner Top + Optional Open Outer Layer
  if (top) {
    const topRgb = parseHexRgb(top.hex, "#FFFFFF");
    const isTee =
      top.name.toLowerCase().includes("kaos") ||
      top.name.toLowerCase().includes("t-shirt");

    const topPoly: Point2[] = outer
      ? [
          { x: 292, y: 74 },
          { x: 384, y: 108 },
          { x: 476, y: 74 },
          { x: 518, y: 108 },
          { x: 518, y: 502 },
          { x: 250, y: 502 },
          { x: 250, y: 108 },
        ]
      : isTee
        ? [
            { x: 304, y: 78 },
            { x: 384, y: 112 },
            { x: 464, y: 78 },
            { x: 556, y: 112 },
            { x: 646, y: 236 },
            { x: 582, y: 278 },
            { x: 526, y: 218 },
            { x: 530, y: 504 },
            { x: 238, y: 504 },
            { x: 242, y: 218 },
            { x: 186, y: 278 },
            { x: 122, y: 236 },
            { x: 212, y: 112 },
          ]
        : [
            { x: 304, y: 76 },
            { x: 384, y: 114 },
            { x: 464, y: 76 },
            { x: 556, y: 110 },
            { x: 650, y: 468 },
            { x: 594, y: 480 },
            { x: 526, y: 218 },
            { x: 530, y: 504 },
            { x: 238, y: 504 },
            { x: 242, y: 218 },
            { x: 174, y: 480 },
            { x: 118, y: 468 },
            { x: 212, y: 110 },
          ];

    fillGarmentPolygon(
      pixels,
      width,
      height,
      topPoly,
      topRgb,
      top.pattern,
      isLightRgb(topRgb) ? 0.78 : 0.68
    );
  }

  if (outer) {
    const outRgb = parseHexRgb(outer.hex, "#64748B");
    const leftPanel: Point2[] = [
      { x: 298, y: 70 },
      { x: 330, y: 98 },
      { x: 334, y: 506 },
      { x: 232, y: 508 },
      { x: 238, y: 222 },
      { x: 170, y: 488 },
      { x: 114, y: 474 },
      { x: 206, y: 108 },
    ];
    const rightPanel: Point2[] = [
      { x: 470, y: 70 },
      { x: 562, y: 108 },
      { x: 654, y: 474 },
      { x: 598, y: 488 },
      { x: 530, y: 222 },
      { x: 536, y: 508 },
      { x: 434, y: 506 },
      { x: 438, y: 98 },
    ];
    fillGarmentPolygon(
      pixels,
      width,
      height,
      leftPanel,
      outRgb,
      outer.pattern,
      0.66
    );
    fillGarmentPolygon(
      pixels,
      width,
      height,
      rightPanel,
      outRgb,
      outer.pattern,
      0.66
    );
  }

  return encodeRgbBufferToPng(width, height, pixels);
}

function parseImagePayload(
  raw: unknown,
  explicitMime: unknown
): { base64: string; mime: string } | null {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) return null;
  const dataUrlMimeMatch = value.match(/^data:([^;,]+);base64,/i);
  const base64 = value.includes(",")
    ? value.slice(value.indexOf(",") + 1).trim()
    : value;
  const rawMime = sanitizeText(
    (typeof explicitMime === "string" && explicitMime) ||
      dataUrlMimeMatch?.[1] ||
      "",
    40
  ).toLowerCase();
  const mime = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
  if (!base64 || !VALID_RASTER_MIME_TYPES.has(mime)) return null;
  return { base64, mime };
}

function errorMessageOf(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  if (typeof error === "string" && error.trim().length > 0) return error;
  if (error && typeof error === "object") {
    const msg = (error as { message?: unknown }).message;
    if (typeof msg === "string" && msg.trim().length > 0) return msg;
  }
  return fallback;
}

class TryOnTimeoutError extends Error {
  constructor(label: string, ms: number) {
    super(`${label} melebihi batas waktu ${Math.round(ms / 1000)} detik.`);
    this.name = "TryOnTimeoutError";
  }
}

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new TryOnTimeoutError(label, ms)),
      ms
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

// ---------------------------------------------------------------------------
// Gemini styling audit (gemini-3.5-flash-lite)
// ---------------------------------------------------------------------------

type GeminiAuditOutcome =
  | { ok: true; analysis: GeminiStylingAnalysis }
  | { ok: false; status: number; error: string };

async function runGeminiStylingAudit(params: {
  apiKey: string;
  imageBase64: string;
  mimeType: string;
  userPrompt: string;
  tb: number;
  bb: number;
  recommendedSize: string;
}): Promise<GeminiAuditOutcome> {
  const { apiKey, imageBase64, mimeType, userPrompt, tb, bb, recommendedSize } =
    params;
  try {
    const ai = new GoogleGenAI({ apiKey });

    const response = await withTimeout(
      ai.models.generateContent({
        model: "gemini-3.5-flash-lite",
        contents: [
          { inlineData: { mimeType, data: imageBase64 } },
          { text: userPrompt },
        ],
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          responseMimeType: "application/json",
        },
      }),
      GEMINI_TIMEOUT_MS,
      "Gemini Styling Audit"
    );

    const fallbackPartText =
      response.candidates?.[0]?.content?.parts
        ?.map((part) => (typeof part.text === "string" ? part.text : ""))
        .join("") ?? "";
    const cleanedJsonText = stripMarkdownCodeFences(
      response.text ?? fallbackPartText
    );

    if (!cleanedJsonText) {
      return {
        ok: false,
        status: 422,
        error:
          "Gemini AI tidak mengembalikan teks JSON untuk foto ini. Pastikan foto berdiri terlihat jelas.",
      };
    }

    let parsed: Partial<GeminiStylingAnalysis>;
    try {
      parsed = JSON.parse(cleanedJsonText) as Partial<GeminiStylingAnalysis>;
    } catch (jsonErr: unknown) {
      return {
        ok: false,
        status: 502,
        error: `Gagal mengurai respons JSON Gemini AI: ${errorMessageOf(jsonErr, "JSON tidak valid")}`,
      };
    }

    return {
      ok: true,
      analysis: {
        fitScore: clampScore(parsed.fitScore, 90),
        lightingFilter:
          sanitizeText(parsed.lightingFilter, 120) || "Cahaya Alami Seimbang",
        fabricDrapeNote:
          sanitizeText(parsed.fabricDrapeNote, 240) ||
          `Jatuh kain ukuran ${recommendedSize} menyesuaikan proporsi ${tb} cm / ${bb} kg dari atasan hingga celana.`,
        stylingVerdict:
          sanitizeText(parsed.stylingVerdict, 320) ||
          "Perpaduan atasan, celana, alas kaki, dan aksesoris tampak proporsional serta serasi dari ujung kepala hingga kaki.",
      },
    };
  } catch (error: unknown) {
    const rawStatus = (error as { status?: unknown })?.status;
    const status =
      typeof rawStatus === "number" && rawStatus >= 400 && rawStatus < 600
        ? rawStatus
        : 500;
    return {
      ok: false,
      status,
      error: errorMessageOf(error, "Unknown error from Gemini API"),
    };
  }
}

// ---------------------------------------------------------------------------
// Multi-Space VTON Fallback Chain:
// 1. yisol/IDM-VTON (`/tryon`)
// 2. Kwai-Kolors/Kolors-Virtual-Try-On (`/tryon`)
// 3. levihsu/OOTDiffusion (`/process_hd`)
// ---------------------------------------------------------------------------

type HfToken = `hf_${string}`;

function resolveHfToken(): HfToken | undefined {
  const raw = process.env.HF_TOKEN?.trim();
  if (!raw) return undefined;
  const cleaned = raw.replace(/^['"]+|['"]+$/g, "").trim();
  return cleaned.startsWith("hf_") ? (cleaned as HfToken) : undefined;
}

function extractImageReference(
  data: unknown,
  rootUrl?: string,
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
      const found = extractImageReference(entry, rootUrl, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (typeof data === "object") {
    const record = data as Record<string, unknown>;
    if (typeof record.url === "string" && record.url) {
      if (/^(https?:\/\/|data:image\/)/i.test(record.url)) return record.url;
      if (record.url.startsWith("/") && rootUrl) {
        return `${rootUrl.replace(/\/$/, "")}${record.url}`;
      }
    }
    if (typeof record.path === "string" && record.path && rootUrl) {
      if (/^https?:\/\//i.test(record.path)) return record.path;
      return `${rootUrl.replace(/\/$/, "")}/gradio_api/file=${record.path}`;
    }
    for (const key of ["image", "value", "composite", "background", "data"]) {
      const found = extractImageReference(record[key], rootUrl, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

async function inlineRemoteImage(
  url: string,
  token?: HfToken
): Promise<string> {
  if (url.startsWith("data:image/")) return url;
  try {
    const res = await withTimeout(
      fetch(url, token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
      10_000,
      "Unduhan hasil Full-Body VTON"
    );
    if (!res.ok) return url;
    const contentType = res.headers.get("content-type")?.split(";")[0]?.trim();
    const mime =
      contentType && contentType.startsWith("image/")
        ? contentType
        : "image/png";
    const buffer = Buffer.from(await res.arrayBuffer());
    return `data:${mime};base64,${buffer.toString("base64")}`;
  } catch {
    return url;
  }
}

interface HfTryOnInput {
  person: Blob;
  garment: Blob;
  garmentDescription: string;
}

interface HfSpaceAdapter {
  spaceId: string;
  source: VirtualTryOnSource;
  label: string;
  timeoutMs: number;
  predict: (client: Client, input: HfTryOnInput) => Promise<unknown>;
}

const HF_SPACE_ADAPTERS: HfSpaceAdapter[] = [
  {
    spaceId: HF_IDM_VTON_SPACE,
    source: "idm-vton",
    label: "IDM-VTON",
    timeoutMs: HF_IDM_VTON_TIMEOUT_MS,
    predict: async (client, input) => {
      const personEditorPayload = {
        background: handle_file(input.person),
        layers: [],
        composite: null,
      };
      try {
        const result = await client.predict("/tryon", {
          dict: personEditorPayload,
          garm_img: handle_file(input.garment),
          garment_des: input.garmentDescription,
          is_checked: true,
          is_checked_crop: false,
          denoise_steps: 30,
          seed: 42,
        });
        return result.data;
      } catch (err: unknown) {
        const msg = errorMessageOf(err, "").toLowerCase();
        if (
          msg.includes("parameter") ||
          msg.includes("keyword") ||
          msg.includes("argument")
        ) {
          const fallbackRes = await client.predict("/tryon", [
            personEditorPayload,
            handle_file(input.garment),
            input.garmentDescription,
            true,
            false,
            30,
            42,
          ]);
          return fallbackRes.data;
        }
        throw err;
      }
    },
  },
  {
    spaceId: HF_KOLORS_SPACE,
    source: "kolors-vton",
    label: "Kolors Virtual Try-On",
    timeoutMs: HF_KOLORS_TIMEOUT_MS,
    predict: async (client, input) => {
      const result = await client.predict("/tryon", [
        handle_file(input.person),
        handle_file(input.garment),
        0,
        true,
      ]);
      return result.data;
    },
  },
  {
    spaceId: HF_OOTD_SPACE,
    source: "oot-diffusion",
    label: "OOTDiffusion HD",
    timeoutMs: HF_OOTD_TIMEOUT_MS,
    predict: async (client, input) => {
      const result = await client.predict("/process_hd", [
        handle_file(input.person),
        handle_file(input.garment),
        1,
        20,
        2.0,
        -1,
      ]);
      return result.data;
    },
  },
];

type HfTryOnOutcome =
  | {
      ok: true;
      imageUrl: string;
      source: VirtualTryOnSource;
      spaceId: string;
      label: string;
    }
  | { ok: false; reason: string; failures: string[] };

function formatShortSpaceFailure(spaceId: string, rawErr: string): string {
  const shortSpace = spaceId.split("/").pop() || spaceId;
  const cleaned = rawErr
    .replace(/<[^>]*>/g, " ")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 72);
  return `${shortSpace}: ${cleaned || "gagal terhubung"}`;
}

function summarizeShortVtonError(
  failures: string[],
  hasHfToken: boolean
): string {
  const base =
    failures.length > 0
      ? failures.join("; ")
      : "Semua Space VTON tidak merespons";
  const withTokenHint = !hasHfToken ? `${base}; HF_TOKEN belum diset` : base;
  return withTokenHint.slice(0, 180);
}

async function runHuggingFaceFullBodyTryOn(
  input: HfTryOnInput
): Promise<HfTryOnOutcome> {
  const token = resolveHfToken();
  const startedAt = Date.now();
  const failures: string[] = [];

  for (const adapter of HF_SPACE_ADAPTERS) {
    const remainingBudget = HF_TOTAL_BUDGET_MS - (Date.now() - startedAt);
    if (remainingBudget < 6_000) {
      failures.push(
        formatShortSpaceFailure(
          adapter.spaceId,
          "sisa waktu antrean habis"
        )
      );
      break;
    }
    const timeoutMs = Math.min(adapter.timeoutMs, remainingBudget);
    let client: Client | null = null;

    try {
      const attempt = (async () => {
        client = await Client.connect(
          adapter.spaceId,
          token ? { token } : undefined
        );
        const rawData = await adapter.predict(client, input);
        return { rawData, rootUrl: client.config?.root };
      })();

      const { rawData, rootUrl } = await withTimeout(
        attempt,
        timeoutMs,
        adapter.spaceId
      );
      const imageRef = extractImageReference(rawData, rootUrl);
      if (!imageRef) {
        failures.push(
          formatShortSpaceFailure(
            adapter.spaceId,
            "respons kosong tanpa gambar"
          )
        );
        continue;
      }
      const imageUrl = await inlineRemoteImage(imageRef, token);
      return {
        ok: true,
        imageUrl,
        source: adapter.source,
        spaceId: adapter.spaceId,
        label: adapter.label,
      };
    } catch (error: unknown) {
      failures.push(
        formatShortSpaceFailure(
          adapter.spaceId,
          errorMessageOf(error, "antrean GPU sibuk")
        )
      );
    } finally {
      try {
        (client as Client | null)?.close();
      } catch {
        // ignore close errors
      }
    }
  }

  return { ok: false, reason: failures.join(" | "), failures };
}

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

export async function POST(request: Request) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const hasHfToken = Boolean(resolveHfToken());

  if (!apiKey && !hasHfToken) {
    return Response.json(
      {
        error:
          "GEMINI_API_KEY atau HF_TOKEN belum dikonfigurasi di server. Tambahkan variabel tersebut pada .env.local / Vercel untuk mengaktifkan Full-Body Virtual Try-On.",
      },
      { status: 503 }
    );
  }

  let body: GeminiTryOnRequestPayload;
  try {
    body = (await request.json()) as GeminiTryOnRequestPayload;
  } catch (parseErr: unknown) {
    const detail =
      parseErr instanceof Error ? parseErr.message : "Format JSON tidak valid.";
    return Response.json(
      { error: `Format permintaan JSON tidak valid: ${detail}` },
      { status: 400 }
    );
  }

  const personImage = parseImagePayload(body.imageBase64, body.mimeType);
  if (!personImage) {
    return Response.json(
      {
        error:
          "Foto asli belum diunggah atau format gambar tidak didukung. Silakan unggah foto full-body berformat JPEG, PNG, atau WebP terlebih dahulu.",
      },
      { status: 400 }
    );
  }

  if (personImage.base64.length > 8_000_000) {
    return Response.json(
      {
        error:
          "Ukuran foto melebihi batas kompresi maksimum. Silakan unggah foto dengan ukuran lebih kecil.",
      },
      { status: 413 }
    );
  }

  const items = Array.isArray(body.items)
    ? body.items.filter(
        (item) =>
          item &&
          typeof item.name === "string" &&
          item.name.trim().length > 0
      )
    : [];

  if (items.length === 0) {
    return Response.json(
      {
        error:
          "Daftar pakaian untuk dianalisis masih kosong. Pastikan minimal terdapat Atasan dan Bawahan pada Look ini.",
      },
      { status: 400 }
    );
  }

  const tbRaw = body.tb ?? body.bodyProfile?.tb;
  const bbRaw = body.bb ?? body.bodyProfile?.bb;
  const tb =
    typeof tbRaw === "number" && Number.isFinite(tbRaw)
      ? Math.round(tbRaw)
      : 168;
  const bb =
    typeof bbRaw === "number" && Number.isFinite(bbRaw)
      ? Math.round(bbRaw)
      : 65;
  const recommendedSize =
    sanitizeText(
      body.recommendedSize ?? body.bodyProfile?.recommendedSize,
      10
    ) || "M";

  const formattedItems = formatItemsForPrompt(items);
  const userPrompt = `Evaluate this preprocessed full-body user photo for head-to-toe virtual try-on styling. Selected complete outfit: ${formattedItems}. Body profile: tb=${tb}cm, bb=${bb}kg, recommendedSize=${recommendedSize}. Return pure JSON: { "fitScore": number, "lightingFilter": string, "fabricDrapeNote": string, "stylingVerdict": string } with all text values in natural Indonesian.`;

  const garmentDescription = buildFullOutfitDescription(
    items,
    body.garmentDescription
  );

  // Layered Outfit Studio Garment Image (Outer + Top + Pants)
  const clientGarmentImage = parseImagePayload(
    body.garmentImageBase64,
    body.garmentMimeType
  );
  const clientGarmentUsable =
    clientGarmentImage !== null &&
    clientGarmentImage.base64.length <= 6_000_000 &&
    (body.garmentIsMultiLayer === true ||
      body.garmentIsFullOutfitCollage === true ||
      Boolean(body.garmentImageBase64));

  const garmentBlob: Blob =
    clientGarmentUsable && clientGarmentImage
      ? new Blob([Buffer.from(clientGarmentImage.base64, "base64")], {
          type: clientGarmentImage.mime,
        })
      : new Blob(
          [new Uint8Array(generateServerFullOutfitCollagePng(items))],
          { type: "image/png" }
        );

  const personBlob = new Blob([Buffer.from(personImage.base64, "base64")], {
    type: personImage.mime,
  });

  const geminiPromise: Promise<GeminiAuditOutcome> = apiKey
    ? runGeminiStylingAudit({
        apiKey,
        imageBase64: personImage.base64,
        mimeType: personImage.mime,
        userPrompt,
        tb,
        bb,
        recommendedSize,
      })
    : Promise.resolve<GeminiAuditOutcome>({
        ok: false,
        status: 503,
        error: "GEMINI_API_KEY tidak tersedia",
      });

  const hfPromise: Promise<HfTryOnOutcome> = runHuggingFaceFullBodyTryOn({
    person: personBlob,
    garment: garmentBlob,
    garmentDescription,
  }).catch((err: unknown): HfTryOnOutcome => {
    const fallbackReason = errorMessageOf(
      err,
      "Space VTON tidak dapat dihubungi"
    );
    return {
      ok: false,
      reason: fallbackReason,
      failures: [fallbackReason],
    };
  });

  const [geminiOutcome, hfOutcome] = await Promise.all([
    geminiPromise,
    hfPromise,
  ]);

  // If all Spaces fail, return concise technical reason in parentheses inside Indonesian error message.
  if (!hfOutcome.ok) {
    const shortError = summarizeShortVtonError(hfOutcome.failures, hasHfToken);
    console.warn(`[gemini-tryon] VTON Spaces failed: ${hfOutcome.reason}`);
    return Response.json(
      {
        error: `Antrean GPU AI sedang penuh atau gagal terhubung (${shortError}). Silakan klik Ulangi Render.`,
      },
      { status: 503 }
    );
  }

  const analysis: GeminiStylingAnalysis = geminiOutcome.ok
    ? geminiOutcome.analysis
    : {
        fitScore: 90,
        lightingFilter: "Cahaya Studio Alami Seimbang",
        fabricDrapeNote: `Proporsi pakaian ukuran ${recommendedSize} dari atasan hingga celana diselaraskan mengikuti postur ${tb} cm / ${bb} kg.`,
        stylingVerdict:
          "Transformasi pakaian menyeluruh dari atasan hingga bawahan menyatu secara proporsional dengan postur dan pencahayaan foto Anda.",
      };

  const overlaySpec = computeHeadToToeOverlaySpec(
    items,
    body.poseLandmarks,
    analysis.lightingFilter
  );

  const hasHeadToToeAddons = Boolean(overlaySpec.eyewear || overlaySpec.footwear);
  const addonSuffix = hasHeadToToeAddons
    ? " Sepatu & aksesoris diselaraskan mengikuti perspektif pose tubuh."
    : "";

  const tryOnStatusNote =
    hfOutcome.source === "idm-vton"
      ? `Transformasi pakaian berlapis berhasil dirender oleh ${hfOutcome.label}.${addonSuffix}`
      : `IDM-VTON sedang penuh — transformasi pakaian berhasil dirender oleh ${hfOutcome.label}.${addonSuffix}`;

  const result: GeminiTryOnResponsePayload = {
    ...analysis,
    generatedImageUrl: hfOutcome.imageUrl,
    tryOnSource: hfOutcome.source,
    tryOnStatusNote,
    overlaySpec,
  };

  return Response.json(result, { status: 200 });
}
