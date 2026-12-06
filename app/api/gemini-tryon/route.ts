import { GoogleGenAI } from "@google/genai";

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
  /** Trimmed Hugging Face token allowing direct browser-to-Space VTON connection without Vercel 60s timeout. */
  hfToken: string;
  /** Optional legacy fields preserved for strict type compatibility with Studio3DTab.tsx. */
  generatedImageUrl?: string;
  tryOnSource?: VirtualTryOnSource;
  tryOnStatusNote?: string;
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

// Strict < 5-second ceiling so the server styling audit + token bridge always responds fast.
const FAST_AUDIT_TIMEOUT_MS = 4_200;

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

function withFastTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Audit timeout after ${ms}ms`)),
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

function resolveTrimmedHfToken(): string {
  const raw = process.env.HF_TOKEN?.trim() || "";
  return raw.replace(/^['"]+|['"]+$/g, "").trim();
}

function buildFallbackAnalysis(
  tb: number,
  bb: number,
  recommendedSize: string
): GeminiStylingAnalysis {
  return {
    fitScore: 91,
    lightingFilter: "Cahaya Studio Alami Seimbang",
    fabricDrapeNote: `Jatuh kain ukuran ${recommendedSize} menyesuaikan proporsi tubuh ${tb} cm / ${bb} kg secara proporsional dari bahu hingga mata kaki.`,
    stylingVerdict:
      "Perpaduan lapisan atasan, outer, celana, alas kaki, dan aksesoris tampak harmonis serta proporsional dari ujung kepala hingga kaki.",
  };
}

export async function POST(request: Request) {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || "";
  const hfToken = resolveTrimmedHfToken();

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

  const fallbackAnalysis = buildFallbackAnalysis(tb, bb, recommendedSize);

  if (!apiKey) {
    const payload: GeminiTryOnResponsePayload = {
      ...fallbackAnalysis,
      hfToken,
    };
    return Response.json(payload, { status: 200 });
  }

  const formattedItems = formatItemsForPrompt(items);
  const userPrompt = `Evaluate this preprocessed full-body user photo for head-to-toe virtual try-on styling. Selected complete outfit: ${formattedItems}. Body profile: tb=${tb}cm, bb=${bb}kg, recommendedSize=${recommendedSize}. Return pure JSON: { "fitScore": number, "lightingFilter": string, "fabricDrapeNote": string, "stylingVerdict": string } with all text values in natural Indonesian.`;

  let analysis: GeminiStylingAnalysis = fallbackAnalysis;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await withFastTimeout(
      ai.models.generateContent({
        model: "gemini-3.5-flash-lite",
        contents: [
          {
            inlineData: {
              mimeType: personImage.mime,
              data: personImage.base64,
            },
          },
          { text: userPrompt },
        ],
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          responseMimeType: "application/json",
        },
      }),
      FAST_AUDIT_TIMEOUT_MS
    );

    const fallbackPartText =
      response.candidates?.[0]?.content?.parts
        ?.map((part) => (typeof part.text === "string" ? part.text : ""))
        .join("") ?? "";
    const cleanedJsonText = stripMarkdownCodeFences(
      response.text ?? fallbackPartText
    );

    if (cleanedJsonText) {
      const parsed = JSON.parse(
        cleanedJsonText
      ) as Partial<GeminiStylingAnalysis>;
      analysis = {
        fitScore: clampScore(parsed.fitScore, fallbackAnalysis.fitScore),
        lightingFilter:
          sanitizeText(parsed.lightingFilter, 120) ||
          fallbackAnalysis.lightingFilter,
        fabricDrapeNote:
          sanitizeText(parsed.fabricDrapeNote, 240) ||
          fallbackAnalysis.fabricDrapeNote,
        stylingVerdict:
          sanitizeText(parsed.stylingVerdict, 320) ||
          fallbackAnalysis.stylingVerdict,
      };
    }
  } catch (err: unknown) {
    console.warn(
      "[gemini-tryon] Fast styling audit fallback triggered:",
      err instanceof Error ? err.message : String(err)
    );
  }

  const payload: GeminiTryOnResponsePayload = {
    fitScore: analysis.fitScore,
    stylingVerdict: analysis.stylingVerdict,
    lightingFilter: analysis.lightingFilter,
    fabricDrapeNote: analysis.fabricDrapeNote,
    hfToken,
  };

  return Response.json(payload, { status: 200 });
}
