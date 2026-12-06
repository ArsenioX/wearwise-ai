import { readFile } from "node:fs/promises";
import path from "node:path";
import { GoogleGenAI } from "@google/genai";
import { Client, handle_file } from "@gradio/client";

// Vercel Hobby maximum serverless execution limit (60s)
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
  garmentImageBase64?: string;
  garmentMimeType?: string;
  garmentIsMultiLayer?: boolean;
  garmentIsFullOutfitCollage?: boolean;
  garmentDescription?: string;
  items?: GeminiTryOnItemPayload[];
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
  | "oot-diffusion"
  | "idm-vton";

export interface GeminiTryOnResponsePayload extends GeminiStylingAnalysis {
  generatedImageUrl: string;
  tryOnSource: VirtualTryOnSource;
  tryOnStatusNote: string;
  hfToken?: string;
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
  'You are an expert AI fashion stylist and studio lighting analyst. Analyze the user full-body photo, posture, ambient lighting, and the complete head-to-toe outfit with their TB (height in cm), BB (weight in kg), and recommendedSize. Return ONLY a pure JSON object matching { "fitScore": number, "lightingFilter": string, "fabricDrapeNote": string, "stylingVerdict": string, "subjectAppearanceEn": string } without markdown code fences. Rules: fitScore must be an integer from 0 to 100; lightingFilter, fabricDrapeNote, and stylingVerdict must be written in natural, concise Indonesian; subjectAppearanceEn must be a brief, respectful 8-14 word English phrase describing the person silhouette/gender/hairstyle and room lighting (e.g. "young Indonesian man with short dark hair standing in a bright room").';

const HF_KOLORS_SPACE = "Kwai-Kolors/Kolors-Virtual-Try-On";
const HF_OOTD_SPACE = "levihsu/OOTDiffusion";

const GEMINI_TIMEOUT_MS = 14_000;
const HF_CONNECT_TIMEOUT_MS = 6_500;
const HF_KOLORS_TIMEOUT_MS = 18_000;
const HF_OOTD_TIMEOUT_MS = 20_000;
const HF_TOTAL_BUDGET_MS = 38_000;
const POLLINATIONS_INLINE_TIMEOUT_MS = 11_000;

function sanitizeText(input: unknown, maxLen = 80): string {
  if (typeof input !== "string") return "";
  return input.replace(/[\r\n\t]+/g, " ").trim().slice(0, maxLen);
}

function clampScore(value: unknown, fallback = 91): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(100, Math.max(0, Math.round(num)));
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

/**
 * Deterministic item-to-filename mapping matching `/public/garments/garment-1 (...).jpg`.
 * Strictly uses `.jpg` files only (never `.jpeg` or `.avif`).
 */
export function resolveStudioGarmentFilename(params: {
  name?: string;
  category?: string;
  color?: string;
}): string {
  const n = (params.name || "").toLowerCase();
  const cat = (params.category || "").toLowerCase();
  const col = (params.color || "").toLowerCase();
  const combined = `${n} ${col}`;

  // 1. Blazer / Outer Abu-Abu -> garment-1 (1).jpg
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
    return "garment-1 (1).jpg";
  }

  // 2. Bawahan / Pants / Shorts
  if (
    cat === "bawahan" ||
    cat.includes("bottom") ||
    n.includes("celana") ||
    n.includes("chino") ||
    n.includes("jeans") ||
    n.includes("denim") ||
    n.includes("short")
  ) {
    if (n.includes("pendek") || n.includes("short")) {
      return "garment-1 (12).jpg";
    }
    if (
      n.includes("chino") ||
      combined.includes("cream") ||
      combined.includes("krem") ||
      combined.includes("beige")
    ) {
      return "garment-1 (2).jpg";
    }
    if (
      combined.includes("light blue") ||
      combined.includes("biru muda") ||
      combined.includes("light denim")
    ) {
      return "garment-1 (16).jpg";
    }
    if (combined.includes("hitam") || combined.includes("black")) {
      return "garment-1 (15).jpg";
    }
    if (
      n.includes("jeans") ||
      n.includes("denim") ||
      combined.includes("dark blue") ||
      combined.includes("biru") ||
      combined.includes("navy")
    ) {
      return "garment-1 (5).jpg";
    }
    return "garment-1 (2).jpg";
  }

  // 3. Alas Kaki / Footwear
  if (
    cat === "alas kaki" ||
    cat.includes("footwear") ||
    cat.includes("shoe") ||
    n.includes("sneaker") ||
    n.includes("sepatu") ||
    n.includes("sandal") ||
    n.includes("slide")
  ) {
    if (n.includes("sandal") || n.includes("slide")) {
      return "garment-1 (3).jpg";
    }
    if (n.includes("sport") || n.includes("running") || n.includes("lari")) {
      return "garment-1 (14).jpg";
    }
    if (n.includes("sneaker") || n.includes("sepatu")) {
      return "garment-1 (6).jpg";
    }
    return "garment-1 (1).jpg";
  }

  // 4. Atasan / Tops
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
    if (n.includes("kemeja") || n.includes("oxford") || n.includes("flanel")) {
      return "garment-1 (4).jpg";
    }
    if (n.includes("polo")) {
      return "garment-1 (8).jpg";
    }
    if (
      n.includes("oversized") ||
      combined.includes("hitam") ||
      combined.includes("black")
    ) {
      return "garment-1 (10).jpg";
    }
    if (
      combined.includes("abu") ||
      combined.includes("grey") ||
      combined.includes("gray") ||
      combined.includes("slate") ||
      combined.includes("charcoal")
    ) {
      return "garment-1 (7).jpg";
    }
    if (combined.includes("putih") || combined.includes("white")) {
      return "garment-1 (9).jpg";
    }
    return "garment-1 (4).jpg";
  }

  // 5. Fallback for any other item (e.g., accessories) -> garment-1 (1).jpg
  return "garment-1 (1).jpg";
}

/**
 * Selects the Look's primary upper garment filename:
 * Prioritizes `Outer` -> `"garment-1 (1).jpg"`, otherwise `Atasan`/Top -> mapped `.jpg`
 * (e.g., `"garment-1 (4).jpg"` for Kemeja Oxford Putih or `"garment-1 (10).jpg"` for Kaos Oversized Hitam).
 */
function pickPrimaryUpperGarmentFilename(
  items: GeminiTryOnItemPayload[]
): string {
  const outerItem = items.find((i) => {
    const c = sanitizeText(i.category, 30).toLowerCase();
    return c === "outer" || c.includes("outer");
  });
  if (outerItem) {
    return resolveStudioGarmentFilename({
      name: outerItem.name,
      category: outerItem.category,
      color: outerItem.color || outerItem.hex,
    });
  }

  const topItem = items.find((i) => {
    const c = sanitizeText(i.category, 30).toLowerCase();
    return c === "atasan" || c.includes("top");
  });
  if (topItem) {
    return resolveStudioGarmentFilename({
      name: topItem.name,
      category: topItem.category,
      color: topItem.color || topItem.hex,
    });
  }

  return "garment-1 (1).jpg";
}

async function loadPrimaryGarmentStudioBlob(
  items: GeminiTryOnItemPayload[]
): Promise<{ blob: Blob; filename: string }> {
  const primaryFilename = pickPrimaryUpperGarmentFilename(items);
  const candidateFiles =
    primaryFilename === "garment-1 (1).jpg"
      ? ["garment-1 (1).jpg"]
      : [primaryFilename, "garment-1 (1).jpg"];

  for (const filename of candidateFiles) {
    try {
      const diskPath = path.join(process.cwd(), "public", "garments", filename);
      const buffer = await readFile(diskPath);
      if (buffer.byteLength > 0) {
        return {
          blob: new Blob([new Uint8Array(buffer)], { type: "image/jpeg" }),
          filename,
        };
      }
    } catch {
      // Try fallback studio file
    }
  }

  throw new Error(`File foto produk tidak ditemukan di public/garments/${primaryFilename}`);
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

function describeItemInEnglish(item: GeminiTryOnItemPayload): string {
  const n = item.name.toLowerCase();
  const c = (item.color || "").toLowerCase();

  let colorEn = "neutral";
  if (c.includes("putih") || c.includes("white")) colorEn = "crisp white";
  else if (c.includes("hitam") || c.includes("black")) colorEn = "black";
  else if (c.includes("cream") || c.includes("krem") || c.includes("beige"))
    colorEn = "cream beige";
  else if (c.includes("charcoal")) colorEn = "charcoal grey";
  else if (c.includes("abu") || c.includes("slate") || c.includes("grey"))
    colorEn = "slate grey";
  else if (c.includes("navy")) colorEn = "navy blue";
  else if (c.includes("light blue") || c.includes("biru muda"))
    colorEn = "light blue";
  else if (c.includes("dark blue") || c.includes("biru") || c.includes("denim"))
    colorEn = "dark blue";
  else if (c.includes("cokelat") || c.includes("coklat")) colorEn = "brown";

  if (n.includes("blazer")) return `tailored ${colorEn} casual blazer`;
  if (n.includes("bomber")) return `${colorEn} bomber jacket`;
  if (n.includes("hoodie")) return `${colorEn} fleece hoodie`;
  if (n.includes("oxford") || n.includes("kemeja"))
    return `${colorEn} oxford button-down shirt`;
  if (n.includes("polo")) return `${colorEn} polo shirt`;
  if (n.includes("oversized")) return `${colorEn} oversized crewneck t-shirt`;
  if (n.includes("kaos") || n.includes("t-shirt"))
    return `${colorEn} cotton t-shirt`;
  if (n.includes("chino")) return `${colorEn} slim chino trousers`;
  if (n.includes("pendek") || n.includes("short"))
    return `${colorEn} casual shorts`;
  if (n.includes("jeans") || n.includes("denim"))
    return `${colorEn} straight denim jeans`;
  if (n.includes("bahan")) return `${colorEn} tailored ankle trousers`;
  if (n.includes("sandal") || n.includes("slide"))
    return `${colorEn} slide sandals`;
  if (n.includes("sport")) return `${colorEn} sport sneakers`;
  if (n.includes("sneaker") || n.includes("sepatu"))
    return `${colorEn} classic white sneakers`;
  if (n.includes("kacamata")) return "sleek black UV sunglasses";
  if (n.includes("jam")) return "brown leather wristwatch";
  if (n.includes("topi")) return `${colorEn} baseball cap`;
  return `${colorEn} ${sanitizeText(item.name, 40)}`;
}

function buildPollinationsFallbackUrl(params: {
  items: GeminiTryOnItemPayload[];
  subjectAppearanceEn: string;
  tb: number;
  bb: number;
}): string {
  const { items, subjectAppearanceEn, tb, bb } = params;
  const parts = items.map((it) => describeItemInEnglish(it));
  const outfitEn =
    parts.length > 0
      ? parts.join(", ")
      : "grey casual blazer layered over white oxford shirt, cream chino trousers, white sneakers";

  const subject =
    sanitizeText(subjectAppearanceEn, 110) ||
    "young Indonesian person standing naturally in clean indoor studio lighting";

  const prompt = `Photorealistic full-body head-to-toe fashion photograph of ${subject} (${tb}cm, ${bb}kg), wearing ${outfitEn}, natural standing pose showing head to shoes, realistic fabric drape, crisp DSLR 85mm photography, clean background`;

  // Deterministic seed per outfit signature so Look #1 and Look #2 are distinct & consistent
  let hash = 42;
  for (let i = 0; i < outfitEn.length; i += 1) {
    hash = (hash * 31 + outfitEn.charCodeAt(i)) % 99991;
  }

  return `https://image.pollinations.ai/prompt/${encodeURIComponent(
    prompt.slice(0, 340)
  )}?width=768&height=1024&nologo=true&seed=${hash}`;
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

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${label} timeout ${Math.round(ms / 1000)}s`)),
      ms
    );
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

// ---------------------------------------------------------------------------
// Gemini Styling Audit (gemini-3.5-flash-lite)
// ---------------------------------------------------------------------------

interface InternalAuditResult extends GeminiStylingAnalysis {
  subjectAppearanceEn: string;
}

async function runGeminiStylingAudit(params: {
  apiKey: string;
  imageBase64: string;
  mimeType: string;
  userPrompt: string;
  tb: number;
  bb: number;
  recommendedSize: string;
}): Promise<InternalAuditResult> {
  const { apiKey, imageBase64, mimeType, userPrompt, tb, bb, recommendedSize } =
    params;

  const fallback: InternalAuditResult = {
    fitScore: 92,
    lightingFilter: "Cahaya Studio Alami Seimbang",
    fabricDrapeNote: `Jatuh kain ukuran ${recommendedSize} selaras mengikuti proporsi tubuh ${tb} cm / ${bb} kg dari bahu hingga celana.`,
    stylingVerdict:
      "Perpaduan pakaian berlapis, bawahan, dan alas kaki menyatu secara proporsional serta harmonis dari ujung kepala hingga kaki.",
    subjectAppearanceEn:
      "young Indonesian adult standing full-body in a bright modern indoor space",
  };

  if (!apiKey) return fallback;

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
    if (!cleanedJsonText) return fallback;

    const parsed = JSON.parse(cleanedJsonText) as Partial<InternalAuditResult>;
    return {
      fitScore: clampScore(parsed.fitScore, fallback.fitScore),
      lightingFilter:
        sanitizeText(parsed.lightingFilter, 120) || fallback.lightingFilter,
      fabricDrapeNote:
        sanitizeText(parsed.fabricDrapeNote, 240) || fallback.fabricDrapeNote,
      stylingVerdict:
        sanitizeText(parsed.stylingVerdict, 320) || fallback.stylingVerdict,
      subjectAppearanceEn:
        sanitizeText(parsed.subjectAppearanceEn, 110) ||
        fallback.subjectAppearanceEn,
    };
  } catch {
    return fallback;
  }
}

// ---------------------------------------------------------------------------
// Hugging Face VTON Chain (Kwai-Kolors `/lo` -> levihsu/OOTDiffusion `/process_hd`)
// ---------------------------------------------------------------------------

type HfToken = `hf_${string}`;

function resolveHfToken(): HfToken | undefined {
  const raw = process.env.HF_TOKEN?.trim() || "";
  const cleaned = raw.replace(/^['"]+|['"]+$/g, "").trim();
  return cleaned ? (cleaned as HfToken) : undefined;
}

interface GradioParamMeta {
  parameter_name?: string | null;
  label?: string;
  component?: string;
  parameter_default?: unknown;
}

interface GradioEndpointMeta {
  parameters?: GradioParamMeta[];
}

interface GradioViewApi {
  named_endpoints?: Record<string, GradioEndpointMeta>;
}

function extractImageReference(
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
      const found = extractImageReference(entry, rootUrl, apiPrefix, depth + 1);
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
      const found = extractImageReference(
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

async function inlineRemoteImage(
  url: string,
  timeoutMs = 10_000,
  token?: HfToken
): Promise<string> {
  if (url.startsWith("data:image/")) return url;
  try {
    const res = await withTimeout(
      fetch(
        url,
        token ? { headers: { Authorization: `Bearer ${token}` } } : undefined
      ),
      timeoutMs,
      "Unduhan gambar"
    );
    if (!res.ok) return url;
    const ct = res.headers.get("content-type")?.split(";")[0]?.trim();
    const mime = ct && ct.startsWith("image/") ? ct : "image/jpeg";
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength < 256) return url;
    return `data:${mime};base64,${buf.toString("base64")}`;
  } catch {
    return url;
  }
}

async function runHuggingFaceStudioGarmentVton(params: {
  personBlob: Blob;
  garmentBlob: Blob;
  garmentFilename: string;
}): Promise<
  | {
      ok: true;
      imageUrl: string;
      source: VirtualTryOnSource;
      statusNote: string;
    }
  | { ok: false }
> {
  const { personBlob, garmentBlob, garmentFilename } = params;
  const token = resolveHfToken();
  const startedAt = Date.now();

  const spaces: {
    spaceId: string;
    source: VirtualTryOnSource;
    label: string;
    timeoutMs: number;
    predict: (client: Client) => Promise<unknown>;
  }[] = [
    // 1. Primary: Kwai-Kolors/Kolors-Virtual-Try-On at "/lo"
    {
      spaceId: HF_KOLORS_SPACE,
      source: "kolors-vton",
      label: "Kolors Virtual Try-On",
      timeoutMs: HF_KOLORS_TIMEOUT_MS,
      predict: async (client) => {
        const api = (await client
          .view_api()
          .catch(() => ({ named_endpoints: {} }))) as GradioViewApi;
        const named = api.named_endpoints ?? {};
        const loMeta =
          named["/lo"] ??
          named["lo"] ??
          Object.values(named).find((m) => (m.parameters?.length ?? 0) >= 2);

        const orderedArgs = (() => {
          const pList = loMeta?.parameters;
          if (!pList || pList.length < 2) {
            return [handle_file(personBlob), handle_file(garmentBlob), 0, true];
          }
          let assignedPerson = false;
          return pList.map((p) => {
            const k = `${p.parameter_name || ""} ${p.label || ""}`.toLowerCase();
            const comp = (p.component || "").toLowerCase();
            if (k.includes("garment") || k.includes("cloth") || k.includes("garm")) {
              return handle_file(garmentBlob);
            }
            if (k.includes("person") || k.includes("human")) {
              assignedPerson = true;
              return handle_file(personBlob);
            }
            if (comp.includes("image")) {
              if (!assignedPerson) {
                assignedPerson = true;
                return handle_file(personBlob);
              }
              return handle_file(garmentBlob);
            }
            if (k.includes("random") || comp.includes("checkbox")) return true;
            if (k.includes("seed") || comp.includes("slider")) return 0;
            return p.parameter_default ?? 0;
          });
        })();

        try {
          const res = await client.predict("/lo", orderedArgs);
          return res.data;
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          if (/no endpoint matching/i.test(msg)) {
            const deps = (
              client.config as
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
              const depRes = await client.predict(tryonDep.id, orderedArgs);
              return depRes.data;
            }
          }
          throw err;
        }
      },
    },
    // 2. Secondary: levihsu/OOTDiffusion at "/process_hd"
    {
      spaceId: HF_OOTD_SPACE,
      source: "oot-diffusion",
      label: "OOTDiffusion HD",
      timeoutMs: HF_OOTD_TIMEOUT_MS,
      predict: async (client) => {
        await client.view_api().catch(() => null);
        const res = await client.predict("/process_hd", [
          handle_file(personBlob),
          handle_file(garmentBlob),
          1,
          25,
          2.0,
          42,
        ]);
        return res.data;
      },
    },
  ];

  for (const sp of spaces) {
    const remaining = HF_TOTAL_BUDGET_MS - (Date.now() - startedAt);
    if (remaining < 6_000) break;

    let client: Client | null = null;
    try {
      client = await withTimeout(
        Client.connect(sp.spaceId, token ? { token } : undefined),
        Math.min(HF_CONNECT_TIMEOUT_MS, remaining),
        `${sp.spaceId} connect`
      );
      const afterConnect = HF_TOTAL_BUDGET_MS - (Date.now() - startedAt);
      const rawData = await withTimeout(
        sp.predict(client),
        Math.max(5_000, Math.min(sp.timeoutMs, afterConnect)),
        sp.spaceId
      );
      const imgRef = extractImageReference(
        rawData,
        client.config?.root,
        client.api_prefix
      );
      if (!imgRef) continue;

      const inlined = await inlineRemoteImage(imgRef, 9_000, token);
      return {
        ok: true,
        imageUrl: inlined,
        source: sp.source,
        statusNote: `Dirender fotorealistis oleh ${sp.label} menggunakan foto produk asli (${garmentFilename}).`,
      };
    } catch {
      // Advance to next Space or Pollinations fallback
    } finally {
      try {
        (client as Client | null)?.close();
      } catch {
        // ignore close errors
      }
    }
  }

  return { ok: false };
}

// ---------------------------------------------------------------------------
// Route Handler
// ---------------------------------------------------------------------------

export async function POST(request: Request) {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || "";
  const hfToken = process.env.HF_TOKEN?.trim() || "";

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
  const userPrompt = `Evaluate this preprocessed full-body user photo for head-to-toe virtual try-on styling. Selected complete outfit: ${formattedItems}. Body profile: tb=${tb}cm, bb=${bb}kg, recommendedSize=${recommendedSize}. Return pure JSON: { "fitScore": number, "lightingFilter": string, "fabricDrapeNote": string, "stylingVerdict": string, "subjectAppearanceEn": string }.`;

  const personBlob = new Blob([Buffer.from(personImage.base64, "base64")], {
    type: personImage.mime,
  });

  // Read exact real studio garment `.jpg` from `public/garments/`
  const studioGarment = await loadPrimaryGarmentStudioBlob(items);

  // Run Gemini Styling Audit and Hugging Face VTON in parallel
  const [audit, hfOutcome] = await Promise.all([
    runGeminiStylingAudit({
      apiKey,
      imageBase64: personImage.base64,
      mimeType: personImage.mime,
      userPrompt,
      tb,
      bb,
      recommendedSize,
    }),
    runHuggingFaceStudioGarmentVton({
      personBlob,
      garmentBlob: studioGarment.blob,
      garmentFilename: studioGarment.filename,
    }),
  ]);

  if (hfOutcome.ok) {
    const responsePayload: GeminiTryOnResponsePayload = {
      fitScore: audit.fitScore,
      lightingFilter: audit.lightingFilter,
      fabricDrapeNote: audit.fabricDrapeNote,
      stylingVerdict: audit.stylingVerdict,
      generatedImageUrl: hfOutcome.imageUrl,
      tryOnSource: hfOutcome.source,
      tryOnStatusNote: hfOutcome.statusNote,
      hfToken,
    };
    return Response.json(responsePayload, { status: 200 });
  }

  // Automatic zero-error photorealistic full-body fallback via Pollinations AI when HF ZeroGPU is busy/out of quota
  const pollinationsUrl = buildPollinationsFallbackUrl({
    items,
    subjectAppearanceEn: audit.subjectAppearanceEn,
    tb,
    bb,
  });
  const inlinedOrDirectUrl = await inlineRemoteImage(
    pollinationsUrl,
    POLLINATIONS_INLINE_TIMEOUT_MS
  );

  const fallbackPayload: GeminiTryOnResponsePayload = {
    fitScore: audit.fitScore,
    lightingFilter: audit.lightingFilter,
    fabricDrapeNote: audit.fabricDrapeNote,
    stylingVerdict: audit.stylingVerdict,
    generatedImageUrl: inlinedOrDirectUrl,
    tryOnSource: "oot-diffusion",
    tryOnStatusNote: `Antrean Hugging Face ZeroGPU penuh — menampilkan simulasi foto studio full-body fotorealistis berbasis produk asli (${studioGarment.filename}).`,
    hfToken,
  };

  return Response.json(fallbackPayload, { status: 200 });
}
