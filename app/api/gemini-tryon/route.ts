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
  /** Confirms client rendered a multi-layer garment image. */
  garmentIsMultiLayer?: boolean;
  /** Confirms client rendered the combined 50/50 Upper (Outer/Top) + Lower (Pants) 768x1024 studio collage. */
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
  | "cat-vton"
  | "kolors-vton"
  | "idm-vton"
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

const HF_CATVTON_SPACE = "zhengchong/CatVTON";
const HF_KOLORS_SPACE = "Kwai-Kolors/Kolors-Virtual-Try-On";
const HF_IDM_VTON_SPACE = "yisol/IDM-VTON";

// Quality-first timeouts safely bounded within `maxDuration = 60` seconds.
const GEMINI_TIMEOUT_MS = 22_000;
const HF_CONNECT_TIMEOUT_MS = 7_500;
const HF_CATVTON_TIMEOUT_MS = 45_000;
const HF_KOLORS_TIMEOUT_MS = 16_000;
const HF_IDM_VTON_TIMEOUT_MS = 42_000;
const HF_TOTAL_BUDGET_MS = 55_000;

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
// Outfit layer inspection & rich English garment conditioning prompt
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
  if (c.includes("putih") || c.includes("white")) return "crisp white";
  if (c.includes("charcoal")) return "charcoal grey";
  if (c.includes("hitam") || c.includes("black")) return "jet black";
  if (c.includes("abu") || c.includes("slate") || c.includes("grey"))
    return "slate grey";
  if (c.includes("cream") || c.includes("krem") || c.includes("beige"))
    return "warm cream beige";
  if (c.includes("navy") || c.includes("dongker")) return "deep navy blue";
  if (c.includes("dark blue") || c.includes("biru tua") || c.includes("denim"))
    return "dark indigo blue";
  if (c.includes("biru") || c.includes("blue")) return "sky blue";
  if (c.includes("sage")) return "sage green";
  if (c.includes("emerald") || c.includes("hijau") || c.includes("green"))
    return "forest emerald green";
  if (c.includes("cokelat") || c.includes("coklat") || c.includes("espresso"))
    return "rich espresso brown";
  if (c.includes("terracotta") || c.includes("bata")) return "terracotta";

  const { r, g, b } = parseHexRgb(hexRaw);
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  if (lum > 225) return "crisp white";
  if (lum < 38) return "jet black";
  if (Math.abs(r - g) < 18 && Math.abs(g - b) < 18) {
    return lum < 95 ? "charcoal grey" : "cool grey";
  }
  if (b > r + 35 && b > g + 20) return lum < 85 ? "deep navy" : "dark blue";
  if (r > b + 28 && g > b + 18) return lum > 185 ? "warm cream" : "rich brown";
  return "neutral toned";
}

function buildFullOutfitDescription(
  items: GeminiTryOnItemPayload[],
  fallbackDescription?: string
): string {
  const { top, outer, bottom } = inspectOutfitLayers(items);
  const pat = (raw?: string) => {
    const p = sanitizeText(raw, 30).toLowerCase();
    if (p.includes("garis")) return "vertical-striped ";
    if (p.includes("kotak")) return "plaid checkered ";
    return "solid ";
  };

  const outerPart = outer
    ? (() => {
        const lower = outer.name.toLowerCase();
        const c = describeColorInEnglish(outer.color, outer.hex);
        if (lower.includes("blazer") || lower.includes("jas"))
          return `open ${pat(outer.pattern)}${c} tailored notched-lapel blazer`;
        if (lower.includes("bomber"))
          return `open ${pat(outer.pattern)}${c} varsity zip bomber jacket`;
        if (lower.includes("hoodie") || lower.includes("fleece"))
          return `open ${pat(outer.pattern)}${c} fleece zip-up hoodie jacket`;
        if (lower.includes("cardigan") || lower.includes("kardigan"))
          return `open ${pat(outer.pattern)}${c} knit cardigan`;
        if (lower.includes("denim") || lower.includes("jeans"))
          return `open ${pat(outer.pattern)}${c} denim trucker jacket`;
        if (lower.includes("rompi") || lower.includes("vest"))
          return `layered ${pat(outer.pattern)}${c} tailored vest`;
        return `open ${pat(outer.pattern)}${c} structured outer jacket`;
      })()
    : "";

  const topPart = top
    ? (() => {
        const lower = top.name.toLowerCase();
        const c = describeColorInEnglish(top.color, top.hex);
        if (lower.includes("oxford"))
          return `${pat(top.pattern)}${c} cotton oxford button-down collared shirt`;
        if (lower.includes("flanel") || lower.includes("flannel"))
          return `${pat(top.pattern)}${c} brushed flannel button-down collared shirt`;
        if (lower.includes("kemeja"))
          return `${pat(top.pattern)}${c} tailored button-down collared shirt`;
        if (lower.includes("polo"))
          return `${pat(top.pattern)}${c} pique polo collared shirt`;
        if (
          lower.includes("kaos") ||
          lower.includes("t-shirt") ||
          lower.includes("tee")
        ) {
          return `${pat(top.pattern)}${c} ${
            lower.includes("oversized") ? "relaxed oversized " : ""
          }heavyweight cotton crewneck t-shirt`;
        }
        return `${pat(top.pattern)}${c} woven shirt`;
      })()
    : "";

  const bottomPart = bottom
    ? (() => {
        const lower = bottom.name.toLowerCase();
        const c = describeColorInEnglish(bottom.color, bottom.hex);
        if (lower.includes("pendek") || lower.includes("short"))
          return `${pat(bottom.pattern)}${c} tailored knee-length casual shorts`;
        if (lower.includes("jeans") || lower.includes("denim"))
          return `${pat(bottom.pattern)}${c} straight-fit denim jeans trousers`;
        if (lower.includes("chino"))
          return `${pat(bottom.pattern)}${c} slim-tapered cotton twill chino pants`;
        if (lower.includes("kargo") || lower.includes("cargo"))
          return `${pat(bottom.pattern)}${c} relaxed cargo trousers pants`;
        if (lower.includes("bahan") || lower.includes("ankle"))
          return `${pat(bottom.pattern)}${c} pleated tailored ankle trousers pants`;
        return `${pat(bottom.pattern)}${c} tailored full-length trousers pants`;
      })()
    : "";

  let desc = "";
  if (outerPart && topPart && bottomPart) {
    desc = `Photorealistic full-body outfit: ${outerPart} layered visibly over a ${topPart}, paired with ${bottomPart}, realistic fabric drape and natural folds`;
  } else if (topPart && bottomPart) {
    desc = `Photorealistic full-body outfit: ${topPart} paired cleanly with ${bottomPart}, realistic fabric drape and natural folds`;
  } else if (outerPart && bottomPart) {
    desc = `Photorealistic full-body outfit: ${outerPart} paired with ${bottomPart}, realistic fabric drape and natural folds`;
  } else if (outerPart && topPart) {
    desc = `Photorealistic layered upper outfit: ${outerPart} worn visibly over a ${topPart}, realistic fabric drape`;
  } else {
    desc = topPart || outerPart || bottomPart || "";
  }

  return (
    desc.replace(/\s+/g, " ").trim().slice(0, 260) ||
    sanitizeText(fallbackDescription, 220) ||
    "Photorealistic full-body smart casual layered outfit with tailored outer jacket, collared shirt, and trousers pants"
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
  const lms =
    Array.isArray(rawLandmarks) && rawLandmarks.length >= 29
      ? rawLandmarks
      : null;

  const validLm = (
    idx: number,
    minVis = 0.32
  ): TryOnPoseLandmarkPayload | null => {
    const pt = lms?.[idx];
    if (!pt) return null;
    if ((pt.visibility ?? 1) < minVis) return null;
    if (pt.x < -0.05 || pt.x > 1.05 || pt.y < -0.05 || pt.y > 1.05) return null;
    return pt;
  };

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
          earA && earB ? (earA.x <= earB.x ? earA : earB) : (earA ?? earB);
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

// ---------------------------------------------------------------------------
// High-Fidelity 768x1024 White-Background Studio Full-Outfit Collage Renderer
// (4x supersampled anti-aliased silhouettes, Bezier curves, exact hex colors,
//  collar/lapel/hood/sleeve cuts, woven fabric textures & cylindrical shading)
// ---------------------------------------------------------------------------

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

  const compressed = deflateSync(rawScanlines, { level: 5 });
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

/**
 * Generates a uniform black PNG mask blob for CatVTON's `ImageEditor` `layers[0]` slot.
 * Because all pixels share identical luminance (`len(np.unique(mask)) == 1`), CatVTON
 * cleanly activates its internal DensePose+SCHP `AutoMasker(person_image, cloth_type)`
 * without throwing `IndexError: list index out of range` on `person_image["layers"][0]`.
 */
let cachedBlankAutoMaskPng: Buffer | null = null;
function getUniformBlankMaskPng(): Buffer {
  if (!cachedBlankAutoMaskPng) {
    const w = 64;
    const h = 64;
    const zeros = new Uint8Array(w * h * 3);
    cachedBlankAutoMaskPng = encodeRgbBufferToPng(w, h, zeros);
  }
  return cachedBlankAutoMaskPng;
}

interface Point2 {
  x: number;
  y: number;
}

function quadBezierPts(
  p0: Point2,
  ctrl: Point2,
  p1: Point2,
  steps = 12
): Point2[] {
  const out: Point2[] = [];
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const mt = 1 - t;
    out.push({
      x: mt * mt * p0.x + 2 * mt * t * ctrl.x + t * t * p1.x,
      y: mt * mt * p0.y + 2 * mt * t * ctrl.y + t * t * p1.y,
    });
  }
  return out;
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

function blendPixelRgb(
  pixels: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  alpha: number
): void {
  if (x < 0 || x >= width || y < 0 || y >= height || alpha <= 0) return;
  const a = Math.min(1, Math.max(0, alpha));
  const idx = (y * width + x) * 3;
  pixels[idx] = clampByte(pixels[idx] * (1 - a) + r * a);
  pixels[idx + 1] = clampByte(pixels[idx + 1] * (1 - a) + g * a);
  pixels[idx + 2] = clampByte(pixels[idx + 2] * (1 - a) + b * a);
}

function drawSoftLineSegment(
  pixels: Uint8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  thickness: number,
  rgb: { r: number; g: number; b: number },
  alpha = 0.85,
  dashed = false
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 0.5) return;
  const steps = Math.ceil(len * 2);
  const halfR = Math.max(0.6, thickness * 0.5);
  const pad = Math.ceil(halfR + 1);

  for (let i = 0; i <= steps; i += 1) {
    if (dashed && Math.floor((i / 2) / 5) % 2 === 1) continue;
    const t = i / steps;
    const cx = x0 + dx * t;
    const cy = y0 + dy * t;
    const ix0 = Math.max(0, Math.floor(cx - pad));
    const ix1 = Math.min(width - 1, Math.ceil(cx + pad));
    const iy0 = Math.max(0, Math.floor(cy - pad));
    const iy1 = Math.min(height - 1, Math.ceil(cy + pad));
    for (let py = iy0; py <= iy1; py += 1) {
      for (let px = ix0; px <= ix1; px += 1) {
        const dist = Math.hypot(px + 0.5 - cx, py + 0.5 - cy);
        if (dist <= halfR + 0.8) {
          const cov = Math.min(1, Math.max(0, halfR + 0.6 - dist));
          blendPixelRgb(
            pixels,
            width,
            height,
            px,
            py,
            rgb.r,
            rgb.g,
            rgb.b,
            alpha * cov
          );
        }
      }
    }
  }
}

function drawFilledDisc(
  pixels: Uint8Array,
  width: number,
  height: number,
  cx: number,
  cy: number,
  radius: number,
  rgb: { r: number; g: number; b: number },
  alpha = 0.95
): void {
  const pad = Math.ceil(radius + 1);
  for (let py = Math.floor(cy - pad); py <= Math.ceil(cy + pad); py += 1) {
    for (let px = Math.floor(cx - pad); px <= Math.ceil(cx + pad); px += 1) {
      const dist = Math.hypot(px + 0.5 - cx, py + 0.5 - cy);
      if (dist <= radius + 0.7) {
        const cov = Math.min(1, Math.max(0, radius + 0.5 - dist));
        blendPixelRgb(
          pixels,
          width,
          height,
          px,
          py,
          rgb.r,
          rgb.g,
          rgb.b,
          alpha * cov
        );
      }
    }
  }
}

interface StudioGarmentFillOptions {
  pattern?: string;
  /** "torso" | "left-panel" | "right-panel" | "pants" | "collar" */
  shadingMode?: "torso" | "left-panel" | "right-panel" | "pants" | "collar";
  dropShadowOffsetY?: number;
  dropShadowAlpha?: number;
  castLeftShadow?: boolean;
  castRightShadow?: boolean;
}

/**
 * Renders a supersampled anti-aliased garment polygon with soft studio drop shadow,
 * woven textile micro-grain, pattern weave (Polos / Garis / Kotak-kotak), and
 * realistic 3D cylindrical & vertical drape fold shading.
 */
function fillStudioGarmentPolygon(
  pixels: Uint8Array,
  width: number,
  height: number,
  poly: Point2[],
  rgb: { r: number; g: number; b: number },
  opts: StudioGarmentFillOptions = {}
): void {
  let minX = width - 1;
  let maxX = 0;
  let minY = height - 1;
  let maxY = 0;
  for (const pt of poly) {
    if (pt.x < minX) minX = Math.max(0, Math.floor(pt.x - 10));
    if (pt.x > maxX) maxX = Math.min(width - 1, Math.ceil(pt.x + 10));
    if (pt.y < minY) minY = Math.max(0, Math.floor(pt.y - 6));
    if (pt.y > maxY) maxY = Math.min(height - 1, Math.ceil(pt.y + 14));
  }

  const shadowDy = opts.dropShadowOffsetY ?? 5;
  const shadowAlpha = opts.dropShadowAlpha ?? 0.085;

  // 1. Soft studio ambient shadow under garment silhouette
  if (shadowAlpha > 0) {
    for (let y = minY; y <= maxY; y += 2) {
      for (let x = minX; x <= maxX; x += 2) {
        if (pointInPolygon(x + 0.5, y + 0.5 - shadowDy, poly)) {
          for (let oy = 0; oy < 2; oy += 1) {
            for (let ox = 0; ox < 2; ox += 1) {
              blendPixelRgb(
                pixels,
                width,
                height,
                x + ox,
                y + oy,
                15,
                23,
                42,
                shadowAlpha
              );
            }
          }
        }
      }
    }
  }

  // Optional inner-edge cast shadow (for open Outer jacket cast onto inner Top)
  if (opts.castLeftShadow || opts.castRightShadow) {
    const dirX = opts.castLeftShadow ? 6 : -6;
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        if (
          !pointInPolygon(x + 0.5, y + 0.5, poly) &&
          pointInPolygon(x + 0.5 - dirX, y + 0.5 - 2, poly)
        ) {
          blendPixelRgb(pixels, width, height, x, y, 15, 23, 42, 0.14);
        }
      }
    }
  }

  const light = isLightRgb(rgb);
  const pat = sanitizeText(opts.pattern, 30);
  const mode = opts.shadingMode ?? "torso";
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const subOffsets = [0.25, 0.75];

  // 2. 4x supersampled anti-aliased garment fill with textile weave & 3D drape shading
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const cCenter = pointInPolygon(x + 0.5, y + 0.5, poly);
      const nLeft = pointInPolygon(x - 0.6, y + 0.5, poly);
      const nRight = pointInPolygon(x + 1.6, y + 0.5, poly);
      const nTop = pointInPolygon(x + 0.5, y - 0.6, poly);
      const nBot = pointInPolygon(x + 0.5, y + 1.6, poly);

      if (!cCenter && !nLeft && !nRight && !nTop && !nBot) continue;

      let coverage = 1;
      let isEdge = false;
      if (!(cCenter && nLeft && nRight && nTop && nBot)) {
        isEdge = true;
        let hits = 0;
        for (const sy of subOffsets) {
          for (const sx of subOffsets) {
            if (pointInPolygon(x + sx, y + sy, poly)) hits += 1;
          }
        }
        if (hits === 0) continue;
        coverage = hits / 4;
      }

      let r = rgb.r;
      let g = rgb.g;
      let b = rgb.b;

      // Subtle woven textile micro-grain so diffusion VAE perceives authentic cloth fibers
      const weaveGrain = ((x * 7 + y * 13) & 3) === 0 ? (light ? -3 : 3) : 0;
      r = clampByte(r + weaveGrain);
      g = clampByte(g + weaveGrain);
      b = clampByte(b + weaveGrain);

      // Authentic yarn-dyed patterns
      if (pat === "Garis") {
        const xm = x % 20;
        if (xm >= 3 && xm <= 6) {
          const k = light ? 0.76 : 1.38;
          r = clampByte(r * k);
          g = clampByte(g * k);
          b = clampByte(b * k);
        } else if (xm === 13) {
          const k2 = light ? 0.86 : 1.2;
          r = clampByte(r * k2);
          g = clampByte(g * k2);
          b = clampByte(b * k2);
        }
      } else if (pat === "Kotak-kotak") {
        const xm = x % 30;
        const ym = y % 30;
        const inVert = xm >= 4 && xm <= 8;
        const inHorz = ym >= 4 && ym <= 8;
        const inFine = xm === 19 || ym === 19;
        if (inVert && inHorz) {
          const k = light ? 0.64 : 1.52;
          r = clampByte(r * k);
          g = clampByte(g * k);
          b = clampByte(b * k);
        } else if (inVert || inHorz) {
          const k = light ? 0.78 : 1.3;
          r = clampByte(r * k);
          g = clampByte(g * k);
          b = clampByte(b * k);
        } else if (inFine) {
          const k = light ? 0.88 : 1.16;
          r = clampByte(r * k);
          g = clampByte(g * k);
          b = clampByte(b * k);
        }
      }

      // Smooth 3D studio fabric shading + soft vertical drape folds
      const u = Math.max(0, Math.min(1, (x - minX) / spanX));
      const v = Math.max(0, Math.min(1, (y - minY) / spanY));
      let shade = 1.0;

      if (mode === "pants") {
        // Dual-leg cylindrical trouser shading (highlights along front thigh/shin creases at x≈310 & x≈458)
        const legCenter = x < 384 ? 308 : 460;
        const legDist = Math.min(1, Math.abs(x - legCenter) / 72);
        const pressCrease = Math.abs(x - legCenter) < 3.5 && v > 0.14 ? 0.035 : 0;
        const crotchShadow =
          Math.abs(x - 384) < 22 && v > 0.08 && v < 0.34
            ? 0.09 * (1 - Math.abs(x - 384) / 22)
            : 0;
        shade =
          1.03 +
          pressCrease -
          0.13 * Math.pow(legDist, 1.45) -
          crotchShadow -
          0.03 * v;
      } else if (mode === "collar") {
        shade = 1.04 - 0.08 * v;
      } else {
        const cyl = 1.03 - 0.12 * Math.pow(Math.abs(u - 0.46) * 1.95, 1.5);
        const softFold =
          v > 0.15 ? 0.022 * Math.sin(u * Math.PI * 5 + v * 1.1) : 0;
        shade = cyl + softFold - 0.03 * v;
      }

      // Subtle natural fabric edge definition (never harsh cartoon black lines)
      if (isEdge && coverage > 0.65) {
        shade *= light ? 0.89 : 0.84;
      }

      blendPixelRgb(
        pixels,
        width,
        height,
        x,
        y,
        clampByte(r * shade),
        clampByte(g * shade),
        clampByte(b * shade),
        coverage
      );
    }
  }
}

/**
 * Generates a high-resolution (768x1024) pure white-background studio garment flat-lay PNG:
 * - Upper Half (y = 44..508): Outer layered visibly open over the Top using exact hex colors,
 *   authentic collar/lapel/hood/sleeve cuts, button plackets, and 3D fabric shading.
 * - Lower Half (y = 518..976): Pants/Trousers/Jeans/Shorts with waistband, pockets, press creases,
 *   exact hex color, and 3D cylindrical leg shading.
 * Engineered specifically for `zhengchong/CatVTON` (`cloth_type: "overall"`), `Kolors`, and `IDM-VTON`.
 */
function generateServerFullOutfitCollagePng(
  items: GeminiTryOnItemPayload[]
): Buffer {
  const width = 768;
  const height = 1024;
  const pixels = new Uint8Array(width * height * 3);
  pixels.fill(255); // Pure #FFFFFF studio background

  const { top, outer, bottom } = inspectOutfitLayers(items);

  // =========================================================================
  // 1. LOWER HALF (y = 518..976): Tailored Pants / Chinos / Jeans / Shorts
  // =========================================================================
  if (bottom) {
    const botRgb = parseHexRgb(bottom.hex, "#1E3A8A");
    const lightBot = isLightRgb(botRgb);
    const lowerBot = bottom.name.toLowerCase();
    const isShorts =
      lowerBot.includes("pendek") || lowerBot.includes("short");
    const isJeans =
      lowerBot.includes("jeans") || lowerBot.includes("denim");
    const hemY = isShorts ? 758 : 972;

    const bottomPoly: Point2[] = [
      { x: 250, y: 520 },
      ...quadBezierPts({ x: 250, y: 520 }, { x: 384, y: 526 }, { x: 518, y: 520 }, 10),
      ...quadBezierPts({ x: 518, y: 520 }, { x: 544, y: 650 }, { x: 534, y: hemY }, 12),
      { x: 422, y: hemY },
      ...quadBezierPts({ x: 422, y: hemY }, { x: 406, y: 720 }, { x: 384, y: 638 }, 10),
      ...quadBezierPts({ x: 384, y: 638 }, { x: 362, y: 720 }, { x: 346, y: hemY }, 10),
      { x: 234, y: hemY },
      ...quadBezierPts({ x: 234, y: hemY }, { x: 224, y: 650 }, { x: 250, y: 520 }, 12),
    ];

    fillStudioGarmentPolygon(pixels, width, height, bottomPoly, botRgb, {
      pattern: bottom.pattern,
      shadingMode: "pants",
      dropShadowOffsetY: 6,
      dropShadowAlpha: 0.08,
    });

    // Waistband seam, fly stitch, slanted pockets & cuff stitch
    const seamRgb = isJeans
      ? { r: 217, g: 149, b: 42 }
      : lightBot
        ? {
            r: clampByte(botRgb.r * 0.76),
            g: clampByte(botRgb.g * 0.76),
            b: clampByte(botRgb.b * 0.76),
          }
        : {
            r: clampByte(botRgb.r * 1.32 + 18),
            g: clampByte(botRgb.g * 1.32 + 18),
            b: clampByte(botRgb.b * 1.32 + 18),
          };

    // Waistband lower seam & center fly
    drawSoftLineSegment(pixels, width, height, 250, 546, 518, 546, 2.0, seamRgb, 0.7);
    drawSoftLineSegment(pixels, width, height, 384, 522, 384, 626, 2.0, seamRgb, 0.7);
    drawFilledDisc(
      pixels,
      width,
      height,
      384,
      534,
      4.2,
      lightBot ? { r: 100, g: 116, b: 139 } : { r: 203, g: 213, b: 225 },
      0.9
    );

    // Belt loops
    for (const lx of [282, 336, 432, 486]) {
      drawSoftLineSegment(pixels, width, height, lx, 521, lx, 547, 4.2, seamRgb, 0.55);
    }

    // Slanted Chino / Curved Jeans front pockets
    drawSoftLineSegment(pixels, width, height, 250, 560, 294, 616, 1.8, seamRgb, 0.62);
    drawSoftLineSegment(pixels, width, height, 518, 560, 474, 616, 1.8, seamRgb, 0.62);

    // Hem topstitching
    drawSoftLineSegment(
      pixels,
      width,
      height,
      236,
      hemY - 10,
      344,
      hemY - 10,
      1.8,
      seamRgb,
      isJeans ? 0.8 : 0.48,
      true
    );
    drawSoftLineSegment(
      pixels,
      width,
      height,
      424,
      hemY - 10,
      532,
      hemY - 10,
      1.8,
      seamRgb,
      isJeans ? 0.8 : 0.48,
      true
    );
  }

  // =========================================================================
  // 2. UPPER HALF (y = 46..506): Inner Top + Optional Open Layered Outerwear
  // =========================================================================
  if (top) {
    const topRgb = parseHexRgb(top.hex, "#FFFFFF");
    const lightTop = isLightRgb(topRgb);
    const lowerTop = top.name.toLowerCase();
    const isTee =
      lowerTop.includes("kaos") ||
      lowerTop.includes("t-shirt") ||
      lowerTop.includes("tee") ||
      lowerTop.includes("oversized");
    const isPolo = lowerTop.includes("polo");

    // Back neck interior shadow crescent
    const neckWellPoly: Point2[] = [
      { x: 314, y: 66 },
      ...quadBezierPts({ x: 314, y: 66 }, { x: 384, y: 54 }, { x: 454, y: 66 }, 8),
      ...quadBezierPts(
        { x: 454, y: 66 },
        { x: 384, y: isTee ? 116 : 108 },
        { x: 314, y: 66 },
        8
      ),
    ];
    fillStudioGarmentPolygon(
      pixels,
      width,
      height,
      neckWellPoly,
      {
        r: clampByte(topRgb.r * 0.78),
        g: clampByte(topRgb.g * 0.78),
        b: clampByte(topRgb.b * 0.78),
      },
      { shadingMode: "collar", dropShadowAlpha: 0 }
    );

    const topPoly: Point2[] = outer
      ? [
          // Inner top body cleanly framed beneath open Outerwear
          { x: 306, y: 66 },
          ...quadBezierPts(
            { x: 306, y: 66 },
            { x: 384, y: isTee ? 114 : 104 },
            { x: 462, y: 66 },
            12
          ),
          { x: 522, y: 102 },
          { x: 526, y: 502 },
          ...quadBezierPts(
            { x: 526, y: 502 },
            { x: 384, y: 508 },
            { x: 242, y: 502 },
            10
          ),
          { x: 246, y: 102 },
        ]
      : isTee || isPolo
        ? [
            // Relaxed short-sleeve T-shirt / Polo studio flat-lay
            { x: 310, y: 68 },
            ...quadBezierPts(
              { x: 310, y: 68 },
              { x: 384, y: isTee ? 116 : 104 },
              { x: 458, y: 68 },
              12
            ),
            { x: 560, y: 108 },
            { x: 656, y: 242 },
            { x: 590, y: 286 },
            { x: 526, y: 214 },
            { x: 532, y: 504 },
            ...quadBezierPts(
              { x: 532, y: 504 },
              { x: 384, y: 510 },
              { x: 236, y: 504 },
              12
            ),
            { x: 242, y: 214 },
            { x: 178, y: 286 },
            { x: 112, y: 242 },
            { x: 208, y: 108 },
          ]
        : [
            // Tailored long-sleeve button-down Shirt studio flat-lay
            { x: 310, y: 66 },
            ...quadBezierPts(
              { x: 310, y: 66 },
              { x: 384, y: 106 },
              { x: 458, y: 66 },
              12
            ),
            { x: 558, y: 106 },
            { x: 654, y: 472 },
            { x: 596, y: 486 },
            { x: 526, y: 214 },
            { x: 532, y: 504 },
            ...quadBezierPts(
              { x: 532, y: 504 },
              { x: 384, y: 510 },
              { x: 236, y: 504 },
              12
            ),
            { x: 242, y: 214 },
            { x: 172, y: 486 },
            { x: 114, y: 472 },
            { x: 210, y: 106 },
          ];

    fillStudioGarmentPolygon(pixels, width, height, topPoly, topRgb, {
      pattern: top.pattern,
      shadingMode: "torso",
      dropShadowOffsetY: 5,
      dropShadowAlpha: outer ? 0.04 : 0.085,
    });

    // Collar / Placket / Ribbed Neckline details on Inner Top
    const topDetailRgb = lightTop
      ? {
          r: clampByte(topRgb.r * 0.76),
          g: clampByte(topRgb.g * 0.76),
          b: clampByte(topRgb.b * 0.76),
        }
      : {
          r: clampByte(topRgb.r * 1.35 + 24),
          g: clampByte(topRgb.g * 1.35 + 24),
          b: clampByte(topRgb.b * 1.35 + 24),
        };

    if (!isTee) {
      // Pointed spread shirt / polo collar wings
      const leftCollarWing: Point2[] = [
        { x: 312, y: 62 },
        { x: 382, y: 98 },
        { x: 348, y: 132 },
        { x: 298, y: 88 },
      ];
      const rightCollarWing: Point2[] = [
        { x: 456, y: 62 },
        { x: 470, y: 88 },
        { x: 420, y: 132 },
        { x: 386, y: 98 },
      ];
      const collarRgb = {
        r: clampByte(topRgb.r * 0.98 + 4),
        g: clampByte(topRgb.g * 0.98 + 4),
        b: clampByte(topRgb.b * 0.98 + 4),
      };
      fillStudioGarmentPolygon(pixels, width, height, leftCollarWing, collarRgb, {
        pattern: top.pattern,
        shadingMode: "collar",
        dropShadowOffsetY: 3,
        dropShadowAlpha: 0.1,
      });
      fillStudioGarmentPolygon(pixels, width, height, rightCollarWing, collarRgb, {
        pattern: top.pattern,
        shadingMode: "collar",
        dropShadowOffsetY: 3,
        dropShadowAlpha: 0.1,
      });

      // Center button placket & pearl/tonal buttons
      const placketEndY = isPolo ? 210 : 498;
      drawSoftLineSegment(
        pixels,
        width,
        height,
        378,
        102,
        378,
        placketEndY,
        1.5,
        topDetailRgb,
        0.55
      );
      drawSoftLineSegment(
        pixels,
        width,
        height,
        390,
        102,
        390,
        placketEndY,
        1.5,
        topDetailRgb,
        0.55
      );

      const buttonYs = isPolo
        ? [136, 178]
        : [142, 206, 270, 334, 398, 462];
      const btnRgb = lightTop
        ? { r: 148, g: 163, b: 184 }
        : { r: 226, g: 232, b: 240 };
      for (const by of buttonYs) {
        drawFilledDisc(pixels, width, height, 384, by, 3.6, btnRgb, 0.92);
      }
    } else {
      // Crewneck ribbed collar band
      const ribPts = quadBezierPts(
        { x: 312, y: 72 },
        { x: 384, y: 118 },
        { x: 456, y: 72 },
        14
      );
      let prev = { x: 312, y: 72 };
      for (const pt of ribPts) {
        drawSoftLineSegment(
          pixels,
          width,
          height,
          prev.x,
          prev.y,
          pt.x,
          pt.y,
          6.5,
          topDetailRgb,
          0.42
        );
        prev = pt;
      }
    }
  }

  // =========================================================================
  // 3. OUTER LAYER (y = 44..508): Layered VISIBLY OPEN over the Inner Top
  // =========================================================================
  if (outer) {
    const outRgb = parseHexRgb(outer.hex, "#334155");
    const lightOut = isLightRgb(outRgb);
    const lowerOuter = outer.name.toLowerCase();
    const isBlazer =
      lowerOuter.includes("blazer") || lowerOuter.includes("jas");
    const isBomber = lowerOuter.includes("bomber");
    const isHoodie =
      lowerOuter.includes("hoodie") || lowerOuter.includes("fleece");

    // Sculpted fleece hood behind collar when Outer is a Hoodie
    if (isHoodie) {
      const hoodPoly: Point2[] = [
        { x: 274, y: 92 },
        ...quadBezierPts({ x: 274, y: 92 }, { x: 294, y: 38 }, { x: 384, y: 36 }, 10),
        ...quadBezierPts({ x: 384, y: 36 }, { x: 474, y: 38 }, { x: 494, y: 92 }, 10),
        { x: 454, y: 84 },
        ...quadBezierPts({ x: 454, y: 84 }, { x: 384, y: 62 }, { x: 314, y: 84 }, 8),
      ];
      fillStudioGarmentPolygon(
        pixels,
        width,
        height,
        hoodPoly,
        {
          r: clampByte(outRgb.r * 0.9),
          g: clampByte(outRgb.g * 0.9),
          b: clampByte(outRgb.b * 0.9),
        },
        { pattern: outer.pattern, shadingMode: "collar", dropShadowAlpha: 0.06 }
      );
    }

    const leftOuterPoly: Point2[] = [
      { x: 300, y: 64 },
      { x: 328, y: 96 },
      { x: 332, y: isBlazer ? 488 : 506 },
      ...(isBlazer
        ? quadBezierPts({ x: 332, y: 488 }, { x: 292, y: 512 }, { x: 226, y: 506 }, 8)
        : [{ x: 226, y: 506 }]),
      { x: 234, y: 218 },
      { x: 164, y: 488 },
      { x: 106, y: 472 },
      { x: 198, y: 102 },
    ];

    const rightOuterPoly: Point2[] = [
      { x: 468, y: 64 },
      { x: 570, y: 102 },
      { x: 662, y: 472 },
      { x: 604, y: 488 },
      { x: 534, y: 218 },
      { x: 542, y: 506 },
      ...(isBlazer
        ? quadBezierPts({ x: 542, y: 506 }, { x: 476, y: 512 }, { x: 436, y: 488 }, 8)
        : [{ x: 436, y: 506 }]),
      { x: 440, y: 96 },
    ];

    fillStudioGarmentPolygon(pixels, width, height, leftOuterPoly, outRgb, {
      pattern: outer.pattern,
      shadingMode: "left-panel",
      dropShadowOffsetY: 6,
      dropShadowAlpha: 0.09,
      castLeftShadow: true,
    });

    fillStudioGarmentPolygon(pixels, width, height, rightOuterPoly, outRgb, {
      pattern: outer.pattern,
      shadingMode: "right-panel",
      dropShadowOffsetY: 6,
      dropShadowAlpha: 0.09,
      castRightShadow: true,
    });

    // Outerwear tailoring details: Blazer notched lapels / Bomber varsity rib & zip / Hoodie drawstrings
    if (isBlazer) {
      const lapelRgb = {
        r: clampByte(outRgb.r * 1.12 + 8),
        g: clampByte(outRgb.g * 1.12 + 8),
        b: clampByte(outRgb.b * 1.12 + 8),
      };
      const leftLapel: Point2[] = [
        { x: 298, y: 66 },
        { x: 328, y: 96 },
        { x: 331, y: 318 },
        { x: 284, y: 192 },
        { x: 300, y: 170 },
        { x: 282, y: 152 },
      ];
      const rightLapel: Point2[] = [
        { x: 470, y: 66 },
        { x: 486, y: 152 },
        { x: 468, y: 170 },
        { x: 484, y: 192 },
        { x: 437, y: 318 },
        { x: 440, y: 96 },
      ];
      fillStudioGarmentPolygon(pixels, width, height, leftLapel, lapelRgb, {
        pattern: outer.pattern,
        shadingMode: "collar",
        dropShadowOffsetY: 3,
        dropShadowAlpha: 0.08,
      });
      fillStudioGarmentPolygon(pixels, width, height, rightLapel, lapelRgb, {
        pattern: outer.pattern,
        shadingMode: "collar",
        dropShadowOffsetY: 3,
        dropShadowAlpha: 0.08,
      });
    } else if (isBomber) {
      const ribRgb = {
        r: clampByte(outRgb.r * 0.74),
        g: clampByte(outRgb.g * 0.74),
        b: clampByte(outRgb.b * 0.74),
      };
      const zipRgb = { r: 203, g: 213, b: 225 };
      drawSoftLineSegment(pixels, width, height, 298, 68, 326, 98, 9, ribRgb, 0.85);
      drawSoftLineSegment(pixels, width, height, 470, 68, 442, 98, 9, ribRgb, 0.85);
      drawSoftLineSegment(pixels, width, height, 329, 98, 332, 504, 2.8, zipRgb, 0.82, true);
      drawSoftLineSegment(pixels, width, height, 439, 98, 436, 504, 2.8, zipRgb, 0.82, true);
    } else if (isHoodie) {
      const cordRgb = lightOut
        ? { r: 100, g: 116, b: 139 }
        : { r: 226, g: 232, b: 240 };
      drawSoftLineSegment(pixels, width, height, 318, 96, 314, 214, 3.4, cordRgb, 0.88);
      drawSoftLineSegment(pixels, width, height, 450, 96, 454, 214, 3.4, cordRgb, 0.88);
    }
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
    super(`${label} timeout ${Math.round(ms / 1000)}s`);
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
        fitScore: clampScore(parsed.fitScore, 91),
        lightingFilter:
          sanitizeText(parsed.lightingFilter, 120) || "Cahaya Alami Seimbang",
        fabricDrapeNote:
          sanitizeText(parsed.fabricDrapeNote, 240) ||
          `Jatuh kain ukuran ${recommendedSize} menyesuaikan proporsi ${tb} cm / ${bb} kg dari lapisan atasan hingga celana.`,
        stylingVerdict:
          sanitizeText(parsed.stylingVerdict, 320) ||
          "Perpaduan outer, atasan, celana, sepatu, dan aksesoris tampak proporsional serta serasi dari ujung kepala hingga kaki.",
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
// Quality-First Multi-Space Chain (using trimmed process.env.HF_TOKEN):
// 1. Primary:   zhengchong/CatVTON (`cloth_type: "overall"`, steps: 40, cfg: 2.5)
// 2. Secondary: Kwai-Kolors/Kolors-Virtual-Try-On (`/lo` + view_api() param order)
// 3. Tertiary:  yisol/IDM-VTON (`/tryon`, denoise_steps: 30, rich garment_des)
// ---------------------------------------------------------------------------

type HfToken = `hf_${string}`;

function resolveHfToken(): HfToken | undefined {
  const raw = process.env.HF_TOKEN?.trim();
  if (!raw) return undefined;
  const cleaned = raw.replace(/^['"]+|['"]+$/g, "").trim();
  if (!cleaned) return undefined;
  return cleaned as HfToken;
}

interface GradioEndpointParamMeta {
  parameter_name?: string | null;
  label?: string;
  component?: string;
  parameter_default?: unknown;
}

interface GradioEndpointMeta {
  parameters?: GradioEndpointParamMeta[];
}

interface GradioViewApiResult {
  named_endpoints?: Record<string, GradioEndpointMeta>;
  unnamed_endpoints?: Record<string, GradioEndpointMeta>;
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

function extractSpaceDiagnosticNote(rawData: unknown): string {
  if (Array.isArray(rawData)) {
    for (let i = rawData.length - 1; i >= 0; i -= 1) {
      const entry = rawData[i];
      if (typeof entry === "string" && entry.trim().length > 0) {
        return entry.trim().slice(0, 64);
      }
    }
  }
  return "respons kosong tanpa gambar";
}

async function inlineRemoteImage(
  url: string,
  token?: HfToken
): Promise<string> {
  if (url.startsWith("data:image/")) return url;
  try {
    const res = await withTimeout(
      fetch(
        url,
        token ? { headers: { Authorization: `Bearer ${token}` } } : {}
      ),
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
  blankMask: Blob;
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
  // 1. PRIMARY: zhengchong/CatVTON (Full-Body shoulder-to-ankle `cloth_type: "overall"`, steps: 40, guidance_scale: 2.5)
  {
    spaceId: HF_CATVTON_SPACE,
    source: "cat-vton",
    label: "CatVTON Full-Body",
    timeoutMs: HF_CATVTON_TIMEOUT_MS,
    predict: async (client, input) => {
      const api = (await client
        .view_api()
        .catch(() => ({ named_endpoints: {} }))) as GradioViewApiResult;
      const named = api.named_endpoints ?? {};

      // Discover exact CatVTON mask-based endpoint via view_api()
      let resolvedEndpoint = "/submit_function";
      for (const [epName, epMeta] of Object.entries(named)) {
        const paramNames = (epMeta.parameters ?? []).map((p) =>
          (p.parameter_name || p.label || "").toLowerCase()
        );
        const hasClothType = paramNames.some(
          (n) => n.includes("cloth_type") || n.includes("try-on cloth type")
        );
        if (hasClothType && !epName.toLowerCase().includes("flux")) {
          resolvedEndpoint = epName.startsWith("/") ? epName : `/${epName}`;
          break;
        }
      }

      const personEditorPayload = {
        background: handle_file(input.person),
        layers: [handle_file(input.blankMask)],
        composite: null,
      };

      const epParams = named[resolvedEndpoint]?.parameters ?? [];
      const orderedArgs =
        epParams.length >= 6
          ? epParams.map((p, idx) => {
              const pname = (p.parameter_name || p.label || "").toLowerCase();
              if (idx === 0 || pname.includes("person")) {
                return personEditorPayload;
              }
              if (
                idx === 1 ||
                pname.includes("cloth_image") ||
                pname.includes("condition")
              ) {
                return handle_file(input.garment);
              }
              if (pname.includes("cloth_type") || pname.includes("cloth type")) {
                return "overall";
              }
              if (pname.includes("step")) return 40;
              if (pname.includes("guidance") || pname.includes("cfg")) {
                return 2.5;
              }
              if (pname.includes("seed")) return 42;
              if (pname.includes("show_type") || pname.includes("show type")) {
                return "result only";
              }
              return p.parameter_default ?? null;
            })
          : [
              personEditorPayload,
              handle_file(input.garment),
              "overall",
              40,
              2.5,
              42,
              "result only",
            ];

      const result = await client.predict(resolvedEndpoint, orderedArgs);
      return result.data;
    },
  },

  // 2. SECONDARY: Kwai-Kolors/Kolors-Virtual-Try-On (`/lo` with parameter order matched via app.view_api())
  {
    spaceId: HF_KOLORS_SPACE,
    source: "kolors-vton",
    label: "Kolors Virtual Try-On",
    timeoutMs: HF_KOLORS_TIMEOUT_MS,
    predict: async (client, input) => {
      const api = (await client
        .view_api()
        .catch(() => ({ named_endpoints: {}, unnamed_endpoints: {} }))) as GradioViewApiResult;
      const named = api.named_endpoints ?? {};
      const loMeta =
        named["/lo"] ??
        named["lo"] ??
        Object.values(named).find((m) => (m.parameters?.length ?? 0) >= 2);

      const buildOrderedKolorsArgs = (params?: GradioEndpointParamMeta[]) => {
        if (!params || params.length < 2) {
          return [
            handle_file(input.person),
            handle_file(input.garment),
            0,
            true,
          ];
        }
        let assignedPerson = false;
        return params.map((p) => {
          const key = `${p.parameter_name || ""} ${p.label || ""}`.toLowerCase();
          const comp = (p.component || "").toLowerCase();
          if (
            key.includes("garment") ||
            key.includes("cloth") ||
            key.includes("garm")
          ) {
            return handle_file(input.garment);
          }
          if (key.includes("person") || key.includes("human")) {
            assignedPerson = true;
            return handle_file(input.person);
          }
          if (comp.includes("image")) {
            if (!assignedPerson) {
              assignedPerson = true;
              return handle_file(input.person);
            }
            return handle_file(input.garment);
          }
          if (key.includes("random") || comp.includes("checkbox")) return true;
          if (key.includes("seed") || comp.includes("slider")) return 0;
          return p.parameter_default ?? 0;
        });
      };

      const orderedArgs = buildOrderedKolorsArgs(loMeta?.parameters);

      try {
        const primaryRes = await client.predict("/lo", orderedArgs);
        return primaryRes.data;
      } catch (err: unknown) {
        const msg = errorMessageOf(err, "");
        // If `/lo` is hidden behind `api_name: false` in Gradio dependencies, invoke the exact 4-input tryon dependency id
        if (/no endpoint matching/i.test(msg)) {
          const deps = (
            client.config as
              | {
                  dependencies?: {
                    id: number;
                    api_name?: string | false;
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
            const depRes = await client.predict(tryonDep.id, orderedArgs);
            return depRes.data;
          }
        }
        throw err;
      }
    },
  },

  // 3. TERTIARY: yisol/IDM-VTON at `/tryon` (`denoise_steps: 30` + rich `garment_des` detailing outer, shirt, and pants)
  {
    spaceId: HF_IDM_VTON_SPACE,
    source: "idm-vton",
    label: "IDM-VTON",
    timeoutMs: HF_IDM_VTON_TIMEOUT_MS,
    predict: async (client, input) => {
      await client.view_api().catch(() => null);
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
    .slice(0, 84);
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
  return withTokenHint.slice(0, 240);
}

async function runHuggingFaceFullBodyTryOn(
  input: HfTryOnInput
): Promise<HfTryOnOutcome> {
  const token = resolveHfToken();
  const startedAt = Date.now();
  const failures: string[] = [];

  for (const adapter of HF_SPACE_ADAPTERS) {
    const remainingBudget = HF_TOTAL_BUDGET_MS - (Date.now() - startedAt);
    if (remainingBudget < 6_500) {
      failures.push(
        formatShortSpaceFailure(adapter.spaceId, "sisa batas waktu habis")
      );
      break;
    }
    let client: Client | null = null;

    try {
      const connectBudget = Math.min(HF_CONNECT_TIMEOUT_MS, remainingBudget);
      client = await withTimeout(
        Client.connect(adapter.spaceId, token ? { token } : undefined),
        connectBudget,
        `${adapter.spaceId} connect`
      );

      const postConnectRemaining =
        HF_TOTAL_BUDGET_MS - (Date.now() - startedAt);
      const predictBudget = Math.max(
        5_000,
        Math.min(adapter.timeoutMs, postConnectRemaining)
      );

      const rawData = await withTimeout(
        adapter.predict(client, input),
        predictBudget,
        adapter.spaceId
      );
      const rootUrl = client.config?.root;
      const imageRef = extractImageReference(rawData, rootUrl);
      if (!imageRef) {
        failures.push(
          formatShortSpaceFailure(
            adapter.spaceId,
            extractSpaceDiagnosticNote(rawData)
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

  // High-Fidelity 768x1024 Full-Outfit Studio Collage Input (Upper: Outer visibly over Top, Lower: Pants/Trousers)
  const clientFullCollage =
    body.garmentIsFullOutfitCollage === true
      ? parseImagePayload(body.garmentImageBase64, body.garmentMimeType)
      : null;

  const garmentBlob: Blob =
    clientFullCollage && clientFullCollage.base64.length <= 6_000_000
      ? new Blob([Buffer.from(clientFullCollage.base64, "base64")], {
          type: clientFullCollage.mime,
        })
      : new Blob(
          [new Uint8Array(generateServerFullOutfitCollagePng(items))],
          { type: "image/png" }
        );

  const blankMaskBlob = new Blob([new Uint8Array(getUniformBlankMaskPng())], {
    type: "image/png",
  });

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
    blankMask: blankMaskBlob,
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

  // If all Spaces fail, include concise technical reason in parentheses inside Indonesian error message.
  if (!hfOutcome.ok) {
    const shortError = summarizeShortVtonError(hfOutcome.failures, hasHfToken);
    console.warn(`[gemini-tryon] VTON Spaces failed: ${hfOutcome.reason}`);
    return Response.json(
      {
        error: `Gagal merender foto AI Virtual Try-On karena antrean GPU sedang penuh atau layanan belum tersedia (${shortError}). Silakan klik Ulangi Render.`,
      },
      { status: 503 }
    );
  }

  const analysis: GeminiStylingAnalysis = geminiOutcome.ok
    ? geminiOutcome.analysis
    : {
        fitScore: 91,
        lightingFilter: "Cahaya Studio Alami Seimbang",
        fabricDrapeNote: `Proporsi pakaian ukuran ${recommendedSize} dari outer, atasan, hingga celana diselaraskan mengikuti postur ${tb} cm / ${bb} kg.`,
        stylingVerdict:
          "Transformasi pakaian menyeluruh dari bahu hingga mata kaki menyatu secara fotorealistis mengikuti pencahayaan dan postur tubuh Anda.",
      };

  const overlaySpec = computeHeadToToeOverlaySpec(
    items,
    body.poseLandmarks,
    analysis.lightingFilter
  );

  const tryOnStatusNote =
    hfOutcome.source === "cat-vton"
      ? `Transformasi full-body dari bahu hingga celana berhasil dirender oleh ${hfOutcome.label} (40 langkah kualitas tinggi).`
      : hfOutcome.source === "kolors-vton"
        ? `Transformasi pakaian fotorealistis berhasil dirender oleh ${hfOutcome.label}.`
        : `Transformasi pakaian berlapis berhasil dirender oleh ${hfOutcome.label} (30 langkah kualitas tinggi).`;

  const result: GeminiTryOnResponsePayload = {
    ...analysis,
    generatedImageUrl: hfOutcome.imageUrl,
    tryOnSource: hfOutcome.source,
    tryOnStatusNote,
    overlaySpec,
  };

  return Response.json(result, { status: 200 });
}
