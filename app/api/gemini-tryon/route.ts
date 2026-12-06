import { deflateSync } from "node:zlib";
import { GoogleGenAI } from "@google/genai";
import { Client, handle_file } from "@gradio/client";

// Vercel Hobby maximum serverless execution limit (prevents default 10s timeout during HF GPU inference).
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

export interface GeminiTryOnRequestPayload {
  imageBase64?: string;
  mimeType?: string;
  /** Clean garment reference image (flat-lay / product photo) as data URL or raw base64. */
  garmentImageBase64?: string;
  garmentMimeType?: string;
  /** Indicates the client already rendered a multi-layer (Outer over Top + Bottom) studio flat-lay. */
  garmentIsMultiLayer?: boolean;
  /** Short English garment description for the VTON diffusion prompt. */
  garmentDescription?: string;
  items?: GeminiTryOnItemPayload[];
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
  | "kolors-vton"
  | "oot-diffusion"
  | "canvas-fallback";

export interface GeminiTryOnResponsePayload extends GeminiStylingAnalysis {
  /** Photorealistic try-on image (data URL, or remote URL if inlining failed). `null` → use local canvas composite. */
  generatedImageUrl: string | null;
  tryOnSource: VirtualTryOnSource;
  /** `true` when external Hugging Face GPU spaces were busy/unavailable and enhanced canvas composite fallback is used. */
  isFallback: boolean;
  /** Friendly Indonesian status note about how the image was produced. */
  tryOnStatusNote: string;
}

const VALID_RASTER_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const CATEGORY_DESCRIPTORS: Record<string, string> = {
  Atasan: "Top (Atasan)",
  Bawahan: "Bottom (Bawahan)",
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
  'You are an expert AI fashion stylist and studio lighting analyst. Analyze the user full-body photo, posture, ambient lighting, and the selected outfit items (including layered outerwear over inner top and bottom trousers) with their TB (height in cm), BB (weight in kg), and recommendedSize. Return ONLY a pure JSON object matching { "fitScore": number, "lightingFilter": string, "fabricDrapeNote": string, "stylingVerdict": string } without markdown code fences. Rules: fitScore must be an integer from 0 to 100; lightingFilter, fabricDrapeNote, and stylingVerdict must all be written in natural, concise Indonesian.';

const HF_PRIMARY_SPACE = "yisol/IDM-VTON";
const HF_KOLORS_SPACE = "Kwai-Kolors/Kolors-Virtual-Try-On";
const HF_OOTD_SPACE = "levihsu/OOTDiffusion";

// Bounded safely inside `maxDuration = 60` so the function always responds cleanly before Vercel cutoff.
const GEMINI_TIMEOUT_MS = 22_000;
const HF_PRIMARY_TIMEOUT_MS = 34_000;
const HF_KOLORS_TIMEOUT_MS = 22_000;
const HF_OOTD_TIMEOUT_MS = 20_000;
const HF_TOTAL_BUDGET_MS = 48_000;

function sanitizeText(input: unknown, maxLen = 80): string {
  if (typeof input !== "string") return "";
  return input.replace(/[\r\n\t]+/g, " ").trim().slice(0, maxLen);
}

function clampScore(value: unknown, fallback = 88): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(100, Math.max(0, Math.round(num)));
}

function clampByte(value: number): number {
  return Math.min(255, Math.max(0, Math.round(value)));
}

function parseHexRgb(hex: string | undefined, fallback = "#64748B"): {
  r: number;
  g: number;
  b: number;
} {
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
// Multi-layer garment inspection, English VTON prompt & studio flat-lay PNG
// ---------------------------------------------------------------------------

interface CategorizedOutfitItems {
  top: GeminiTryOnItemPayload | null;
  outer: GeminiTryOnItemPayload | null;
  bottom: GeminiTryOnItemPayload | null;
  footwear: GeminiTryOnItemPayload | null;
}

function inspectOutfitLayers(
  items: GeminiTryOnItemPayload[]
): CategorizedOutfitItems {
  let top: GeminiTryOnItemPayload | null = null;
  let outer: GeminiTryOnItemPayload | null = null;
  let bottom: GeminiTryOnItemPayload | null = null;
  let footwear: GeminiTryOnItemPayload | null = null;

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
    }
  }

  return { top, outer, bottom, footwear };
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
  if (c.includes("merah") || c.includes("maroon")) return "burgundy";

  const { r, g, b } = parseHexRgb(hexRaw);
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  if (lum > 225) return "white";
  if (lum < 38) return "black";
  if (Math.abs(r - g) < 18 && Math.abs(g - b) < 18) {
    return lum < 95 ? "charcoal grey" : "grey";
  }
  if (b > r + 35 && b > g + 20) return lum < 85 ? "navy" : "dark blue";
  if (r > b + 28 && g > b + 18) return lum > 185 ? "cream" : "brown";
  if (g > r + 15 && g > b + 15) return "olive green";
  return "neutral";
}

function describePatternPrefix(patternRaw: string | undefined): string {
  const p = sanitizeText(patternRaw, 30).toLowerCase();
  if (p.includes("garis") || p.includes("strip")) return "striped ";
  if (p.includes("kotak") || p.includes("plaid") || p.includes("check"))
    return "plaid ";
  return "";
}

function describeOuterItemEn(item: GeminiTryOnItemPayload): string {
  const lower = sanitizeText(item.name, 80).toLowerCase();
  const color = describeColorInEnglish(item.color, item.hex);
  const pat = describePatternPrefix(item.pattern);

  if (lower.includes("blazer")) {
    const casualPrefix = lower.includes("kasual") ? "casual " : "tailored ";
    return `${casualPrefix}${pat}${color} blazer`;
  }
  if (lower.includes("bomber")) {
    return `${pat}${color} bomber jacket`;
  }
  if (lower.includes("hoodie")) {
    return `${pat}${color} fleece zip hoodie jacket`;
  }
  if (lower.includes("kardigan") || lower.includes("cardigan")) {
    return `${pat}${color} knit cardigan`;
  }
  if (lower.includes("denim") || lower.includes("jeans")) {
    return `${pat}${color} denim jacket`;
  }
  if (lower.includes("parka") || lower.includes("windbreaker")) {
    return `${pat}${color} windbreaker jacket`;
  }
  return `${pat}${color} casual jacket`;
}

function describeTopItemEn(item: GeminiTryOnItemPayload): string {
  const lower = sanitizeText(item.name, 80).toLowerCase();
  const color = describeColorInEnglish(item.color, item.hex);
  const pat = describePatternPrefix(item.pattern);

  if (lower.includes("oxford")) {
    return `${pat}${color} oxford shirt`;
  }
  if (lower.includes("flanel") || lower.includes("flannel")) {
    return `${pat}${color} flannel shirt`;
  }
  if (lower.includes("kemeja") || lower.includes("shirt")) {
    return `${pat}${color} button-down shirt`;
  }
  if (lower.includes("polo")) {
    return `${pat}${color} polo shirt`;
  }
  if (
    lower.includes("kaos") ||
    lower.includes("t-shirt") ||
    lower.includes("tee")
  ) {
    const fit = lower.includes("oversized") ? "oversized " : "crewneck ";
    return `${pat}${color} ${fit}t-shirt`;
  }
  return `${pat}${color} casual shirt`;
}

function describeBottomItemEn(item: GeminiTryOnItemPayload): string {
  const lower = sanitizeText(item.name, 80).toLowerCase();
  const color = describeColorInEnglish(item.color, item.hex);
  const pat = describePatternPrefix(item.pattern);

  if (lower.includes("jeans") || lower.includes("denim")) {
    return `${pat}${color} jeans`;
  }
  if (lower.includes("chino")) {
    return `${pat}${color} chino pants`;
  }
  if (lower.includes("bahan") || lower.includes("formal")) {
    return `${pat}${color} tailored trousers`;
  }
  if (lower.includes("pendek") || lower.includes("short")) {
    return `${pat}${color} casual shorts`;
  }
  if (lower.includes("kargo") || lower.includes("cargo")) {
    return `${pat}${color} cargo pants`;
  }
  if (lower.includes("rok") || lower.includes("skirt")) {
    return `${pat}${color} skirt`;
  }
  return `${pat}${color} pants`;
}

function describeFootwearItemEn(item: GeminiTryOnItemPayload): string {
  const lower = sanitizeText(item.name, 80).toLowerCase();
  const color = describeColorInEnglish(item.color, item.hex);
  if (lower.includes("sneaker") || lower.includes("sepatu")) {
    return `${color} sneakers`;
  }
  if (lower.includes("sandal") || lower.includes("slide")) {
    return `${color} slide sandals`;
  }
  if (lower.includes("crocs") || lower.includes("clog")) {
    return `${color} clogs`;
  }
  return `${color} shoes`;
}

/**
 * Builds a rich English VTON garment prompt explicitly detailing outer jacket/blazer,
 * inner shirt, and pants color/fit (e.g., "casual grey blazer layered open over a white oxford shirt and dark blue jeans").
 */
function buildMultiLayerGarmentDescription(
  items: GeminiTryOnItemPayload[],
  fallbackDescription?: string
): string {
  const { top, outer, bottom, footwear } = inspectOutfitLayers(items);

  const outerDesc = outer ? describeOuterItemEn(outer) : "";
  const topDesc = top ? describeTopItemEn(top) : "";
  const bottomDesc = bottom ? describeBottomItemEn(bottom) : "";
  const shoeDesc = footwear ? describeFootwearItemEn(footwear) : "";

  let description = "";
  if (outerDesc && topDesc && bottomDesc) {
    description = `${outerDesc} layered open over a ${topDesc} and ${bottomDesc}`;
  } else if (outerDesc && topDesc) {
    description = `${outerDesc} layered open over a ${topDesc}`;
  } else if (topDesc && bottomDesc) {
    description = `${topDesc} worn with ${bottomDesc}`;
  } else if (outerDesc && bottomDesc) {
    description = `${outerDesc} worn with ${bottomDesc}`;
  } else {
    description = topDesc || outerDesc || bottomDesc || "";
  }

  if (shoeDesc && description && description.length < 155) {
    description = `${description}, finished with ${shoeDesc}`;
  }

  const cleaned = description.replace(/\s+/g, " ").trim().slice(0, 200);
  if (cleaned) return cleaned;
  return sanitizeText(fallbackDescription, 180) || "smart casual layered outfit";
}

// Pure Node.js CRC32 lookup table for valid PNG chunk encoding without external native bindings.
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
    rawScanlines[rowStart] = 0; // Filter type 0 (None)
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
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = 2; // Truecolor RGB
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

function sampleFabricPixel(
  x: number,
  y: number,
  minX: number,
  maxX: number,
  rgb: { r: number; g: number; b: number },
  pattern: string | undefined
): { r: number; g: number; b: number } {
  const light = isLightRgb(rgb);
  const pat = sanitizeText(pattern, 30);
  let r = rgb.r;
  let g = rgb.g;
  let b = rgb.b;

  if (pat === "Garis") {
    const mod = x % 24;
    if (mod >= 4 && mod < 9) {
      const k = light ? 0.72 : 1.42;
      r = clampByte(r * k);
      g = clampByte(g * k);
      b = clampByte(b * k);
    }
  } else if (pat === "Kotak-kotak") {
    const xm = x % 32;
    const ym = y % 32;
    if ((xm >= 6 && xm < 11) || (ym >= 6 && ym < 11)) {
      const k = light ? 0.7 : 1.45;
      r = clampByte(r * k);
      g = clampByte(g * k);
      b = clampByte(b * k);
    }
  }

  // Subtle studio cylindrical shading across garment width
  const u = Math.max(0, Math.min(1, (x - minX) / Math.max(1, maxX - minX)));
  const shade = 1 - 0.12 * Math.pow(Math.abs(u - 0.44) * 2, 1.5) + (u > 0.25 && u < 0.55 ? 0.03 : 0);

  return {
    r: clampByte(r * shade),
    g: clampByte(g * shade),
    b: clampByte(b * shade),
  };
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

  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      if (!pointInPolygon(x + 0.5, y + 0.5, poly)) continue;
      const onBorder =
        !pointInPolygon(x - 1.5, y + 0.5, poly) ||
        !pointInPolygon(x + 2.5, y + 0.5, poly) ||
        !pointInPolygon(x + 0.5, y - 1.5, poly) ||
        !pointInPolygon(x + 0.5, y + 2.5, poly);

      const idx = (y * width + x) * 3;
      if (onBorder) {
        pixels[idx] = clampByte(rgb.r * outlineScale);
        pixels[idx + 1] = clampByte(rgb.g * outlineScale);
        pixels[idx + 2] = clampByte(rgb.b * outlineScale);
      } else {
        const col = sampleFabricPixel(x, y, minX, maxX, rgb, pattern);
        pixels[idx] = col.r;
        pixels[idx + 1] = col.g;
        pixels[idx + 2] = col.b;
      }
    }
  }
}

/**
 * Server-side studio white-background (768x1024) multi-layer flat-lay PNG generator.
 * When an Outer (Blazer Kasual, Jaket Bomber, Hoodie Fleece) is present, renders the Outer
 * layered visibly open over the inner Top with coordinated Bottom trousers below.
 */
function generateServerLayeredFlatLayPng(
  items: GeminiTryOnItemPayload[]
): Buffer {
  const width = 768;
  const height = 1024;
  const pixels = new Uint8Array(width * height * 3);
  pixels.fill(255); // Clean #FFFFFF studio background

  const { top, outer, bottom, footwear } = inspectOutfitLayers(items);

  // 1. Coordinated Bottom (Bawahan) neatly styled below the upper hem (y = 748..948)
  if (bottom) {
    const botRgb = parseHexRgb(bottom.hex, "#1D4ED8");
    const bottomPoly: Point2[] = [
      { x: 242, y: 742 },
      { x: 526, y: 742 },
      { x: 544, y: 946 },
      { x: 404, y: 946 },
      { x: 384, y: 815 },
      { x: 364, y: 946 },
      { x: 224, y: 946 },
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

  // Optional subtle Footwear toe-caps under trousers hem (y = 952..986)
  if (footwear) {
    const shoeRgb = parseHexRgb(footwear.hex, "#F8FAFC");
    for (const cx of [292, 476]) {
      const shoePoly: Point2[] = [
        { x: cx - 44, y: 952 },
        { x: cx + 44, y: 952 },
        { x: cx + 50, y: 986 },
        { x: cx - 50, y: 986 },
      ];
      fillGarmentPolygon(pixels, width, height, shoePoly, shoeRgb, "Polos", 0.7);
    }
  }

  // 2. Inner Top (Atasan) rendered cleanly across the center torso
  if (top) {
    const topRgb = parseHexRgb(top.hex, "#FFFFFF");
    const lowerTop = sanitizeText(top.name, 80).toLowerCase();
    const isTee =
      lowerTop.includes("kaos") ||
      lowerTop.includes("t-shirt") ||
      lowerTop.includes("tee");

    const topPoly: Point2[] = outer
      ? [
          // Full inner shirt torso & collar visible inside the open outerwear
          { x: 292, y: 146 },
          { x: 348, y: 178 },
          { x: 420, y: 178 },
          { x: 476, y: 146 },
          { x: 526, y: 185 },
          { x: 526, y: 758 },
          { x: 242, y: 758 },
          { x: 242, y: 185 },
        ]
      : isTee
        ? [
            { x: 304, y: 155 },
            { x: 384, y: 196 },
            { x: 464, y: 155 },
            { x: 568, y: 194 },
            { x: 672, y: 356 },
            { x: 594, y: 414 },
            { x: 540, y: 344 },
            { x: 546, y: 766 },
            { x: 222, y: 766 },
            { x: 228, y: 344 },
            { x: 174, y: 414 },
            { x: 96, y: 356 },
            { x: 200, y: 194 },
          ]
        : [
            { x: 302, y: 150 },
            { x: 384, y: 204 },
            { x: 466, y: 150 },
            { x: 566, y: 192 },
            { x: 672, y: 695 },
            { x: 608, y: 712 },
            { x: 538, y: 340 },
            { x: 546, y: 768 },
            { x: 222, y: 768 },
            { x: 230, y: 340 },
            { x: 160, y: 712 },
            { x: 96, y: 695 },
            { x: 202, y: 192 },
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

    // Shirt collar wings when not a crewneck t-shirt
    if (!isTee) {
      const collarShade = {
        r: clampByte(topRgb.r * 0.95),
        g: clampByte(topRgb.g * 0.95),
        b: clampByte(topRgb.b * 0.95),
      };
      fillGarmentPolygon(
        pixels,
        width,
        height,
        [
          { x: 312, y: 136 },
          { x: 380, y: 178 },
          { x: 346, y: 214 },
          { x: 298, y: 168 },
        ],
        collarShade,
        "Polos",
        0.72
      );
      fillGarmentPolygon(
        pixels,
        width,
        height,
        [
          { x: 456, y: 136 },
          { x: 470, y: 168 },
          { x: 422, y: 214 },
          { x: 388, y: 178 },
        ],
        collarShade,
        "Polos",
        0.72
      );
    }
  }

  // 3. Outer (Blazer Kasual / Jaket Bomber / Hoodie Fleece) layered VISIBLY OPEN over the inner Top
  if (outer) {
    const outRgb = parseHexRgb(outer.hex, "#64748B");
    const lowerOuter = sanitizeText(outer.name, 80).toLowerCase();
    const isHoodie = lowerOuter.includes("hoodie");
    const isBlazer = lowerOuter.includes("blazer");

    // Sculpted hood behind neck when Outer is a Hoodie
    if (isHoodie) {
      const hoodRgb = {
        r: clampByte(outRgb.r * 0.88),
        g: clampByte(outRgb.g * 0.88),
        b: clampByte(outRgb.b * 0.88),
      };
      fillGarmentPolygon(
        pixels,
        width,
        height,
        [
          { x: 266, y: 164 },
          { x: 288, y: 92 },
          { x: 384, y: 74 },
          { x: 480, y: 92 },
          { x: 502, y: 164 },
          { x: 454, y: 154 },
          { x: 384, y: 132 },
          { x: 314, y: 154 },
        ],
        hoodRgb,
        "Polos",
        0.65
      );
    }

    // Soft cast shadow from open outer panels onto the inner shirt
    const shadowBandLeft: Point2[] = [
      { x: 318, y: 172 },
      { x: 334, y: 172 },
      { x: 342, y: 758 },
      { x: 318, y: 758 },
    ];
    const shadowBandRight: Point2[] = [
      { x: 434, y: 172 },
      { x: 450, y: 172 },
      { x: 450, y: 758 },
      { x: 426, y: 758 },
    ];
    for (const sb of [shadowBandLeft, shadowBandRight]) {
      for (let y = 172; y <= 758; y += 1) {
        for (let x = 316; x <= 452; x += 1) {
          if (!pointInPolygon(x + 0.5, y + 0.5, sb)) continue;
          const idx = (y * width + x) * 3;
          pixels[idx] = clampByte(pixels[idx] * 0.84);
          pixels[idx + 1] = clampByte(pixels[idx + 1] * 0.84);
          pixels[idx + 2] = clampByte(pixels[idx + 2] * 0.86);
        }
      }
    }

    // Left open outer jacket panel + long sleeve
    const leftOuterPanel: Point2[] = [
      { x: 298, y: 140 },
      { x: 326, y: 174 },
      { x: 332, y: isBlazer ? 746 : 776 },
      { x: 214, y: 782 },
      { x: 222, y: 348 },
      { x: 154, y: 734 },
      { x: 88, y: 716 },
      { x: 194, y: 190 },
    ];

    // Right open outer jacket panel + long sleeve
    const rightOuterPanel: Point2[] = [
      { x: 470, y: 140 },
      { x: 574, y: 190 },
      { x: 680, y: 716 },
      { x: 614, y: 734 },
      { x: 546, y: 348 },
      { x: 554, y: 782 },
      { x: 436, y: isBlazer ? 746 : 776 },
      { x: 442, y: 174 },
    ];

    fillGarmentPolygon(
      pixels,
      width,
      height,
      leftOuterPanel,
      outRgb,
      outer.pattern,
      0.66
    );
    fillGarmentPolygon(
      pixels,
      width,
      height,
      rightOuterPanel,
      outRgb,
      outer.pattern,
      0.66
    );

    // Tailored notched blazer lapels when Outer is a Blazer
    if (isBlazer) {
      const lapelRgb = {
        r: clampByte(outRgb.r * 1.12),
        g: clampByte(outRgb.g * 1.12),
        b: clampByte(outRgb.b * 1.12),
      };
      fillGarmentPolygon(
        pixels,
        width,
        height,
        [
          { x: 294, y: 144 },
          { x: 328, y: 174 },
          { x: 332, y: 455 },
          { x: 282, y: 300 },
          { x: 298, y: 268 },
          { x: 278, y: 248 },
        ],
        lapelRgb,
        outer.pattern,
        0.62
      );
      fillGarmentPolygon(
        pixels,
        width,
        height,
        [
          { x: 474, y: 144 },
          { x: 490, y: 248 },
          { x: 470, y: 268 },
          { x: 486, y: 300 },
          { x: 436, y: 455 },
          { x: 440, y: 174 },
        ],
        lapelRgb,
        outer.pattern,
        0.62
      );
    }
  }

  return encodeRgbBufferToPng(width, height, pixels);
}

/** Parses a data URL or raw base64 string into a clean base64 payload + normalized mime type. */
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
      const finishReason = response.candidates?.[0]?.finishReason;
      const reasonDetail = finishReason ? ` (finishReason: ${finishReason})` : "";
      return {
        ok: false,
        status: 422,
        error: `Gemini AI tidak mengembalikan teks JSON untuk foto ini${reasonDetail}. Pastikan Anda mengunggah foto berdiri yang jelas.`,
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
        fitScore: clampScore(parsed.fitScore, 88),
        lightingFilter:
          sanitizeText(parsed.lightingFilter, 120) || "Cahaya Alami Seimbang",
        fabricDrapeNote:
          sanitizeText(parsed.fabricDrapeNote, 240) ||
          `Jatuh kain ukuran ${recommendedSize} menyesuaikan proporsi ${tb} cm / ${bb} kg secara rapi dan proporsional.`,
        stylingVerdict:
          sanitizeText(parsed.stylingVerdict, 320) ||
          "Perpaduan warna dan lapisan pakaian terlihat serasi, proporsional, serta menyatu alami dengan pencahayaan foto Anda.",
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
// Hugging Face Spaces virtual try-on (@gradio/client)
// ---------------------------------------------------------------------------

type HfToken = `hf_${string}`;

function resolveHfToken(): HfToken | undefined {
  const token = process.env.HF_TOKEN?.trim();
  return token && token.startsWith("hf_") ? (token as HfToken) : undefined;
}

/** Recursively finds the first image reference (FileData.url / path / data URL) in a Gradio response. */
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

/** Downloads a Space output file and inlines it as a data URL so it survives Space file expiry & enables downloads. */
async function inlineRemoteImage(
  url: string,
  token?: HfToken
): Promise<string> {
  if (url.startsWith("data:image/")) return url;
  try {
    const res = await withTimeout(
      fetch(url, token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
      10_000,
      "Unduhan hasil try-on"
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
  source: Exclude<VirtualTryOnSource, "canvas-fallback">;
  label: string;
  timeoutMs: number;
  predict: (client: Client, input: HfTryOnInput) => Promise<unknown>;
}

const HF_SPACE_ADAPTERS: HfSpaceAdapter[] = [
  {
    spaceId: HF_PRIMARY_SPACE,
    source: "idm-vton",
    label: "IDM-VTON",
    timeoutMs: HF_PRIMARY_TIMEOUT_MS,
    predict: async (client, input) => {
      const result = await client.predict("/tryon", {
        dict: {
          background: handle_file(input.person),
          layers: [],
          composite: null,
        },
        garm_img: handle_file(input.garment),
        garment_des: input.garmentDescription,
        is_checked: true,
        is_checked_crop: false,
        denoise_steps: 30,
        seed: 42,
      });
      return result.data;
    },
  },
  {
    spaceId: HF_KOLORS_SPACE,
    source: "kolors-vton",
    label: "Kolors Virtual Try-On",
    timeoutMs: HF_KOLORS_TIMEOUT_MS,
    predict: async (client, input) => {
      // Positional parameters [person_img/imgs, garment_img/garm_img, seed, randomize_seed]
      // avoid mismatch across Space revisions.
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
    label: "OOTDiffusion",
    timeoutMs: HF_OOTD_TIMEOUT_MS,
    predict: async (client, input) => {
      try {
        const result = await client.predict("/process_hd", {
          vton_img: handle_file(input.person),
          garm_img: handle_file(input.garment),
          n_samples: 1,
          n_steps: 20,
          image_scale: 2.0,
          seed: -1,
        });
        return result.data;
      } catch {
        const fallbackResult = await client.predict("/process_dc", {
          vton_img: handle_file(input.person),
          garm_img: handle_file(input.garment),
          category: "Upper-body",
          n_samples: 1,
          n_steps: 20,
          image_scale: 2.0,
          seed: -1,
        });
        return fallbackResult.data;
      }
    },
  },
];

type HfTryOnOutcome =
  | {
      ok: true;
      imageUrl: string;
      source: HfSpaceAdapter["source"];
      spaceId: string;
      label: string;
    }
  | { ok: false; reason: string };

async function runHuggingFaceTryOn(
  input: HfTryOnInput
): Promise<HfTryOnOutcome> {
  const token = resolveHfToken();
  const startedAt = Date.now();
  const failures: string[] = [];

  for (const adapter of HF_SPACE_ADAPTERS) {
    const remainingBudget = HF_TOTAL_BUDGET_MS - (Date.now() - startedAt);
    if (remainingBudget < 7_000) {
      failures.push(`${adapter.spaceId}: sisa waktu antrean tidak mencukupi`);
      break;
    }
    const timeoutMs = Math.min(adapter.timeoutMs, remainingBudget);
    let client: Client | null = null;

    try {
      const attempt = (async () => {
        client = await Client.connect(
          adapter.spaceId,
          token ? { token } : {}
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
        failures.push(`${adapter.spaceId}: respons tidak berisi gambar`);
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
        `${adapter.spaceId}: ${errorMessageOf(error, "antrean GPU sibuk")}`
      );
    } finally {
      try {
        (client as Client | null)?.close();
      } catch {
        // ignore close errors
      }
    }
  }

  return { ok: false, reason: failures.join(" | ") };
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
          "GEMINI_API_KEY belum dikonfigurasi di server. Tambahkan GEMINI_API_KEY (dan HF_TOKEN untuk akselerasi VTON) pada environment variable (.env.local / Vercel).",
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
          "Foto asli belum diunggah atau format gambar tidak didukung. Silakan unggah foto asli berformat JPEG, PNG, atau WebP terlebih dahulu sebelum menggunakan AI Virtual Try-On.",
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
          "Daftar pakaian untuk dianalisis masih kosong. Pastikan minimal terdapat Atasan dan Bawahan pada look ini.",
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
  const userPrompt = `Evaluate this preprocessed full-body user photo for virtual try-on styling. Selected multi-layer outfit: ${formattedItems}. Body profile: tb=${tb}cm, bb=${bb}kg, recommendedSize=${recommendedSize}. Return pure JSON: { "fitScore": number, "lightingFilter": string, "fabricDrapeNote": string, "stylingVerdict": string } with all text values in natural Indonesian.`;

  // Build rich multi-layer English VTON garment description inspecting Outer, Top, Bottom & Footwear
  const garmentDescription = buildMultiLayerGarmentDescription(
    items,
    body.garmentDescription
  );

  // Inspect outfit layers: if client provided a multi-layer studio flat-lay (or no Outer is present
  // and client sent a valid garment image), use it; otherwise generate a server-side multi-layer
  // white-background flat-lay PNG showing Outer visibly layered over Top + Bottom.
  const { outer: outerLayerItem } = inspectOutfitLayers(items);
  const clientGarmentImage = parseImagePayload(
    body.garmentImageBase64,
    body.garmentMimeType
  );
  const clientGarmentUsable =
    clientGarmentImage !== null &&
    clientGarmentImage.base64.length <= 6_000_000 &&
    (!outerLayerItem || body.garmentIsMultiLayer === true);

  let garmentBlob: Blob;
  if (clientGarmentUsable && clientGarmentImage) {
    garmentBlob = new Blob(
      [Buffer.from(clientGarmentImage.base64, "base64")],
      { type: clientGarmentImage.mime }
    );
  } else {
    const layeredPngBuffer = generateServerLayeredFlatLayPng(items);
    garmentBlob = new Blob([new Uint8Array(layeredPngBuffer)], {
      type: "image/png",
    });
  }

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

  const hfPromise: Promise<HfTryOnOutcome> = runHuggingFaceTryOn({
    person: personBlob,
    garment: garmentBlob,
    garmentDescription,
  }).catch(
    (err: unknown): HfTryOnOutcome => ({
      ok: false,
      reason: errorMessageOf(err, "Space tidak dapat dihubungi"),
    })
  );

  const [geminiOutcome, hfOutcome] = await Promise.all([
    geminiPromise,
    hfPromise,
  ]);

  if (!hfOutcome.ok) {
    console.warn(
      `[gemini-tryon] Virtual try-on HF fallback: ${hfOutcome.reason}`
    );
  }

  // Only return a hard HTTP error if Gemini failed with an authentication/key configuration error (401/403)
  // AND Hugging Face VTON also failed; otherwise gracefully fall back to enhanced canvas composite (`isFallback: true`).
  if (
    !geminiOutcome.ok &&
    !hfOutcome.ok &&
    (geminiOutcome.status === 401 || geminiOutcome.status === 403)
  ) {
    return Response.json(
      { error: geminiOutcome.error },
      { status: geminiOutcome.status }
    );
  }

  const analysis: GeminiStylingAnalysis = geminiOutcome.ok
    ? geminiOutcome.analysis
    : {
        fitScore: 88,
        lightingFilter: "Cahaya Studio Alami Seimbang",
        fabricDrapeNote: `Proporsi lapisan pakaian ukuran ${recommendedSize} diselaraskan mengikuti postur ${tb} cm / ${bb} kg.`,
        stylingVerdict: outerLayerItem
          ? `Layering ${outerLayerItem.name} di atas pakaian dalam memberi dimensi rapi dan proporsional untuk postur Anda.`
          : "Perpaduan warna dan siluet pakaian tampak serasi serta menyatu alami dengan pencahayaan foto.",
      };

  const isFallback = !hfOutcome.ok;
  let tryOnStatusNote: string;

  if (hfOutcome.ok) {
    tryOnStatusNote =
      hfOutcome.source === "idm-vton"
        ? `Foto try-on realistis berhasil dirender oleh ${hfOutcome.label} (Hugging Face GPU).`
        : `IDM-VTON sedang penuh, foto try-on realistis berhasil dirender oleh ${hfOutcome.label} (Hugging Face GPU).`;
    if (!geminiOutcome.ok) {
      tryOnStatusNote += " Ringkasan gaya menggunakan profil proporsi lokal.";
    }
  } else {
    tryOnStatusNote =
      "Semua antrean GPU Hugging Face sedang sibuk — menampilkan komposit kanvas fotorealistis berlapis. Klik 🔄 Ulangi Render kapan saja untuk mencoba kembali render AI penuh.";
  }

  const result: GeminiTryOnResponsePayload = {
    ...analysis,
    generatedImageUrl: hfOutcome.ok ? hfOutcome.imageUrl : null,
    tryOnSource: hfOutcome.ok ? hfOutcome.source : "canvas-fallback",
    isFallback,
    tryOnStatusNote,
  };

  return Response.json(result, { status: 200 });
}
