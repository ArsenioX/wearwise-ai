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

export interface GeminiTryOnRequestPayload {
  imageBase64?: string;
  mimeType?: string;
  items?: GeminiTryOnItemPayload[];
  bodyProfile?: GeminiTryOnBodyProfilePayload;
  tb?: number;
  bb?: number;
  recommendedSize?: string;
}

export interface GeminiTryOnResponsePayload {
  fitScore: number;
  lightingFilter: string;
  fabricDrapeNote: string;
  stylingVerdict: string;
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

  const rawImageBase64 =
    typeof body.imageBase64 === "string" ? body.imageBase64.trim() : "";
  const dataUrlMimeMatch = rawImageBase64.match(/^data:([^;,]+);base64,/i);
  const cleanImageBase64 = rawImageBase64.includes(",")
    ? rawImageBase64.slice(rawImageBase64.indexOf(",") + 1).trim()
    : rawImageBase64;

  const rawMime = sanitizeText(
    body.mimeType || dataUrlMimeMatch?.[1] || "",
    40
  ).toLowerCase();
  const normalizedMime = rawMime === "image/jpg" ? "image/jpeg" : rawMime;

  if (!cleanImageBase64 || !VALID_RASTER_MIME_TYPES.has(normalizedMime)) {
    return Response.json(
      {
        error:
          "Foto asli belum diunggah atau format gambar tidak didukung. Silakan unggah foto asli berformat JPEG, PNG, atau WebP terlebih dahulu sebelum menggunakan Gemini AI.",
      },
      { status: 400 }
    );
  }

  if (cleanImageBase64.length > 8_000_000) {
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
  const userPrompt = `Evaluate this preprocessed full-body user photo for virtual try-on styling. Selected outfit: ${formattedItems}. Body profile: tb=${tb}cm, bb=${bb}kg, recommendedSize=${recommendedSize}. Return pure JSON: { "fitScore": number, "lightingFilter": string, "fabricDrapeNote": string, "stylingVerdict": string } with all text values in natural Indonesian.`;

  try {
    const ai = new GoogleGenAI({ apiKey });

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: [
        {
          inlineData: {
            mimeType: normalizedMime,
            data: cleanImageBase64,
          },
        },
        {
          text: userPrompt,
        },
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
      return Response.json(
        {
          error: `Gemini AI tidak mengembalikan teks JSON untuk foto ini${reasonDetail}. Pastikan Anda mengunggah foto berdiri yang jelas.`,
        },
        { status: 422 }
      );
    }

    let parsed: Partial<GeminiTryOnResponsePayload>;
    try {
      parsed = JSON.parse(cleanedJsonText) as Partial<GeminiTryOnResponsePayload>;
    } catch (jsonErr: unknown) {
      const parseMsg =
        jsonErr instanceof Error ? jsonErr.message : String(jsonErr);
      return Response.json(
        {
          error: `Gagal mengurai respons JSON Gemini AI: ${parseMsg}`,
        },
        { status: 502 }
      );
    }

    const result: GeminiTryOnResponsePayload = {
      fitScore: clampScore(parsed.fitScore, 88),
      lightingFilter:
        sanitizeText(parsed.lightingFilter, 120) || "Cahaya Alami Seimbang",
      fabricDrapeNote:
        sanitizeText(parsed.fabricDrapeNote, 240) ||
        `Jatuh kain ukuran ${recommendedSize} menyesuaikan proporsi ${tb} cm / ${bb} kg secara rapi dan proporsional.`,
      stylingVerdict:
        sanitizeText(parsed.stylingVerdict, 320) ||
        "Perpaduan warna dan siluet pakaian terlihat serasi, proporsional, serta menyatu alami dengan pencahayaan foto Anda.",
    };

    return Response.json(result, { status: 200 });
  } catch (error: unknown) {
    const rawStatus = (error as { status?: unknown })?.status;
    const status =
      typeof rawStatus === "number" && rawStatus >= 400 && rawStatus < 600
        ? rawStatus
        : 500;
    const errorMessage =
      error instanceof Error && error.message.trim().length > 0
        ? error.message
        : typeof error === "string" && error.trim().length > 0
          ? error
          : "Unknown error from Gemini API";

    return Response.json({ error: errorMessage }, { status });
  }
}
