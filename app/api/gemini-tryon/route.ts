import { GoogleGenAI } from "@google/genai";
import { Client, handle_file } from "@gradio/client";

// Hugging Face public GPU queues can be slow — allow enough time for the Space round-trip.
export const maxDuration = 120;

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

export type VirtualTryOnSource = "idm-vton" | "kolors-vton" | "canvas-fallback";

export interface GeminiTryOnResponsePayload extends GeminiStylingAnalysis {
  /** Photorealistic try-on image (data URL, or remote URL if inlining failed). `null` → use local canvas composite. */
  generatedImageUrl: string | null;
  tryOnSource: VirtualTryOnSource;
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
  'You are an expert AI fashion stylist and studio lighting analyst. Analyze the user full-body photo, posture, ambient lighting, and the selected outfit items with their TB (height in cm), BB (weight in kg), and recommendedSize. Return ONLY a pure JSON object matching { "fitScore": number, "lightingFilter": string, "fabricDrapeNote": string, "stylingVerdict": string } without markdown code fences. Rules: fitScore must be an integer from 0 to 100; lightingFilter, fabricDrapeNote, and stylingVerdict must all be written in natural, concise Indonesian.';

const HF_PRIMARY_SPACE = "yisol/IDM-VTON";
const HF_FALLBACK_SPACE = "Kwai-Kolors/Kolors-Virtual-Try-On";
const HF_PRIMARY_TIMEOUT_MS = 65_000;
const HF_FALLBACK_TIMEOUT_MS = 40_000;
const HF_TOTAL_BUDGET_MS = 100_000;

function sanitizeText(input: unknown, maxLen = 80): string {
  if (typeof input !== "string") return "";
  return input.replace(/[\r\n\t]+/g, " ").trim().slice(0, maxLen);
}

function clampScore(value: unknown, fallback = 88): number {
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

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TryOnTimeoutError(label, ms)), ms);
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
// Gemini styling audit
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

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: [
        { inlineData: { mimeType, data: imageBase64 } },
        { text: userPrompt },
      ],
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        responseMimeType: "application/json",
      },
    });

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
          "Perpaduan warna dan siluet pakaian terlihat serasi, proporsional, serta menyatu alami dengan pencahayaan foto Anda.",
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
// Hugging Face Spaces virtual try-on
// ---------------------------------------------------------------------------

type HfToken = `hf_${string}`;

function resolveHfToken(): HfToken | undefined {
  const token = process.env.HF_TOKEN?.trim();
  return token && token.startsWith("hf_") ? (token as HfToken) : undefined;
}

/** Recursively finds the first image reference (FileData.url / path / data URL) in a Gradio response. */
function extractImageReference(data: unknown, depth = 0): string | null {
  if (depth > 5 || data == null) return null;
  if (typeof data === "string") {
    return /^(https?:\/\/|data:image\/)/i.test(data) ? data : null;
  }
  if (Array.isArray(data)) {
    for (const entry of data) {
      const found = extractImageReference(entry, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (typeof data === "object") {
    const record = data as Record<string, unknown>;
    if (typeof record.url === "string" && record.url) return record.url;
    for (const key of ["image", "value", "composite", "background"]) {
      const found = extractImageReference(record[key], depth + 1);
      if (found) return found;
    }
  }
  return null;
}

/** Downloads a Space output file and inlines it as a data URL so it survives Space file expiry & enables downloads. */
async function inlineRemoteImage(url: string, token?: HfToken): Promise<string> {
  if (url.startsWith("data:image/")) return url;
  try {
    const res = await withTimeout(
      fetch(url, token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
      20_000,
      "Unduhan hasil try-on"
    );
    if (!res.ok) return url;
    const contentType = res.headers.get("content-type")?.split(";")[0]?.trim();
    const mime =
      contentType && contentType.startsWith("image/") ? contentType : "image/png";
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
  timeoutMs: number;
  predict: (client: Client, input: HfTryOnInput) => Promise<unknown>;
}

const HF_SPACE_ADAPTERS: HfSpaceAdapter[] = [
  {
    spaceId: HF_PRIMARY_SPACE,
    source: "idm-vton",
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
    spaceId: HF_FALLBACK_SPACE,
    source: "kolors-vton",
    timeoutMs: HF_FALLBACK_TIMEOUT_MS,
    predict: async (client, input) => {
      const result = await client.predict("/tryon", {
        person_img: handle_file(input.person),
        garment_img: handle_file(input.garment),
        seed: 0,
        randomize_seed: true,
      });
      return result.data;
    },
  },
];

type HfTryOnOutcome =
  | { ok: true; imageUrl: string; source: HfSpaceAdapter["source"]; spaceId: string }
  | { ok: false; reason: string };

async function runHuggingFaceTryOn(input: HfTryOnInput): Promise<HfTryOnOutcome> {
  const token = resolveHfToken();
  const startedAt = Date.now();
  const failures: string[] = [];

  for (const adapter of HF_SPACE_ADAPTERS) {
    const remainingBudget = HF_TOTAL_BUDGET_MS - (Date.now() - startedAt);
    if (remainingBudget < 8_000) {
      failures.push(`${adapter.spaceId}: sisa waktu antrean tidak mencukupi`);
      break;
    }
    const timeoutMs = Math.min(adapter.timeoutMs, remainingBudget);
    let client: Client | null = null;

    try {
      const attempt = (async () => {
        client = await Client.connect(
          adapter.spaceId,
          token ? { hf_token: token } : {}
        );
        return adapter.predict(client, input);
      })();
      const data = await withTimeout(attempt, timeoutMs, adapter.spaceId);
      const imageRef = extractImageReference(data);
      if (!imageRef) {
        failures.push(`${adapter.spaceId}: respons tidak berisi gambar`);
        continue;
      }
      const imageUrl = await inlineRemoteImage(imageRef, token);
      return { ok: true, imageUrl, source: adapter.source, spaceId: adapter.spaceId };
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
  if (!apiKey) {
    return Response.json(
      {
        error:
          "GEMINI_API_KEY belum dikonfigurasi di server. Tambahkan GEMINI_API_KEY pada environment variable (.env.local / Vercel) untuk mengaktifkan fitur Gemini AI.",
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
          "Foto asli belum diunggah atau format gambar tidak didukung. Silakan unggah foto asli berformat JPEG, PNG, atau WebP terlebih dahulu sebelum menggunakan Gemini AI.",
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

  const garmentImage = parseImagePayload(
    body.garmentImageBase64,
    body.garmentMimeType
  );
  const garmentTooLarge =
    garmentImage !== null && garmentImage.base64.length > 6_000_000;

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
  const userPrompt = `Evaluate this preprocessed full-body user photo for virtual try-on styling. Selected outfit: ${formattedItems}. Body profile: tb=${tb}cm, bb=${bb}kg, recommendedSize=${recommendedSize}. Return pure JSON: { "fitScore": number, "lightingFilter": string, "fabricDrapeNote": string, "stylingVerdict": string } with all text values in natural Indonesian.`;

  const garmentDescription =
    sanitizeText(body.garmentDescription, 160) ||
    sanitizeText(items[0]?.name, 80) ||
    "casual garment";

  const geminiPromise = runGeminiStylingAudit({
    apiKey,
    imageBase64: personImage.base64,
    mimeType: personImage.mime,
    userPrompt,
    tb,
    bb,
    recommendedSize,
  });

  const hfPromise: Promise<HfTryOnOutcome> =
    garmentImage && !garmentTooLarge
      ? runHuggingFaceTryOn({
          person: new Blob([Buffer.from(personImage.base64, "base64")], {
            type: personImage.mime,
          }),
          garment: new Blob([Buffer.from(garmentImage.base64, "base64")], {
            type: garmentImage.mime,
          }),
          garmentDescription,
        }).catch(
          (err: unknown): HfTryOnOutcome => ({
            ok: false,
            reason: errorMessageOf(err, "Space tidak dapat dihubungi"),
          })
        )
      : Promise.resolve<HfTryOnOutcome>({
          ok: false,
          reason: garmentTooLarge
            ? "gambar referensi pakaian terlalu besar"
            : "gambar referensi pakaian tidak tersedia",
        });

  const [geminiOutcome, hfOutcome] = await Promise.all([geminiPromise, hfPromise]);

  if (!hfOutcome.ok) {
    console.warn(`[gemini-tryon] Virtual try-on HF fallback: ${hfOutcome.reason}`);
  }

  // Gemini failed and no photoreal image either → surface the exact Gemini error (previous behavior).
  if (!geminiOutcome.ok && !hfOutcome.ok) {
    return Response.json(
      { error: geminiOutcome.error },
      { status: geminiOutcome.status }
    );
  }

  const analysis: GeminiStylingAnalysis = geminiOutcome.ok
    ? geminiOutcome.analysis
    : {
        fitScore: 85,
        lightingFilter: "Cahaya Alami Seimbang",
        fabricDrapeNote: `Jatuh kain ukuran ${recommendedSize} menyesuaikan proporsi ${tb} cm / ${bb} kg.`,
        stylingVerdict:
          "Audit gaya Gemini sementara tidak tersedia, namun foto try-on realistis berhasil dibuat untuk look ini.",
      };

  let tryOnStatusNote: string;
  if (hfOutcome.ok) {
    const spaceLabel =
      hfOutcome.source === "idm-vton" ? "IDM-VTON" : "Kolors Virtual Try-On";
    tryOnStatusNote =
      hfOutcome.source === "idm-vton"
        ? `Foto realistis dihasilkan oleh ${spaceLabel} (Hugging Face).`
        : `Server IDM-VTON sedang sibuk, foto realistis dihasilkan oleh ${spaceLabel} (Hugging Face).`;
    if (!geminiOutcome.ok) {
      tryOnStatusNote += " Audit gaya Gemini sementara tidak tersedia.";
    }
  } else {
    tryOnStatusNote =
      "Antrean GPU publik Hugging Face sedang penuh atau melebihi batas waktu, jadi kami menampilkan komposit kanvas fotorealistis lokal. Coba lagi beberapa saat lagi untuk hasil AI penuh.";
  }

  const result: GeminiTryOnResponsePayload = {
    ...analysis,
    generatedImageUrl: hfOutcome.ok ? hfOutcome.imageUrl : null,
    tryOnSource: hfOutcome.ok ? hfOutcome.source : "canvas-fallback",
    tryOnStatusNote,
  };

  return Response.json(result, { status: 200 });
}
