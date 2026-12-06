import { GoogleGenAI, Type } from "@google/genai";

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

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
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
  'You are an expert AI fashion stylist and studio lighting analyst. Analyze the user full-body photo, posture, ambient lighting, and the selected outfit items with their TB (height in cm), BB (weight in kg), and recommendedSize. Return ONLY a strict JSON object matching { "fitScore": number, "lightingFilter": string, "fabricDrapeNote": string, "stylingVerdict": string }. Rules: fitScore must be an integer from 0 to 100; lightingFilter, fabricDrapeNote, and stylingVerdict must all be written in natural, concise Indonesian.';

function sanitizeText(input: unknown, maxLen = 80): string {
  if (typeof input !== "string") return "";
  return input.replace(/[\r\n\t]+/g, " ").trim().slice(0, maxLen);
}

function clampScore(value: unknown, fallback = 88): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(100, Math.max(0, Math.round(num)));
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("```")) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();
  }
  return trimmed;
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

function mapGeminiErrorToIndonesian(err: unknown): {
  status: number;
  message: string;
} {
  const rawMessage =
    err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const upper = rawMessage.toUpperCase();
  const statusMatch =
    typeof (err as { status?: unknown })?.status === "number"
      ? ((err as { status: number }).status ?? 500)
      : 500;

  if (
    statusMatch === 429 ||
    upper.includes("429") ||
    upper.includes("RESOURCE_EXHAUSTED") ||
    upper.includes("QUOTA") ||
    upper.includes("RATE LIMIT") ||
    upper.includes("RATE_LIMIT")
  ) {
    return {
      status: 429,
      message:
        "Batas permintaan gratis (rate limit) Gemini API sedang tercapai. Silakan tunggu sekitar 30–60 detik lalu coba kembali, atau gunakan pratinjau Overlay Vektor.",
    };
  }

  if (
    statusMatch === 401 ||
    statusMatch === 403 ||
    upper.includes("API_KEY_INVALID") ||
    (upper.includes("INVALID ARGUMENT") && upper.includes("API KEY")) ||
    upper.includes("PERMISSION_DENIED") ||
    upper.includes("UNAUTHENTICATED")
  ) {
    return {
      status: 403,
      message:
        "Kunci API Gemini (GEMINI_API_KEY) tidak valid atau tidak memiliki izin akses ke model gemini-2.5-flash. Periksa kembali konfigurasi environment variable Anda.",
    };
  }

  if (upper.includes("SAFETY") || upper.includes("BLOCKED")) {
    return {
      status: 422,
      message:
        "Permintaan ditolak oleh filter keamanan konten AI. Gunakan foto berdiri full-body dengan pencahayaan jelas dan pakaian rapi.",
    };
  }

  return {
    status: 500,
    message:
      "Gagal memproses analisis & render Gemini AI saat ini. Silakan periksa koneksi internet atau coba beberapa saat lagi.",
  };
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
  } catch {
    return Response.json(
      { error: "Format permintaan JSON tidak valid." },
      { status: 400 }
    );
  }

  const rawImageBase64 =
    typeof body.imageBase64 === "string" ? body.imageBase64.trim() : "";
  const cleanImageBase64 = rawImageBase64.includes(",")
    ? rawImageBase64.slice(rawImageBase64.indexOf(",") + 1)
    : rawImageBase64;

  if (!cleanImageBase64) {
    return Response.json(
      {
        error:
          "Data foto pengguna tidak ditemukan. Silakan unggah ulang foto full-body Anda terlebih dahulu.",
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

  const normalizedMime = sanitizeText(body.mimeType, 30).toLowerCase();
  const mimeType = ALLOWED_MIME_TYPES.has(normalizedMime)
    ? normalizedMime === "image/jpg"
      ? "image/jpeg"
      : normalizedMime
    : "image/jpeg";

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
  const userPrompt = `Evaluate this preprocessed full-body user photo for virtual try-on styling. Selected outfit: ${formattedItems}. Body profile: tb=${tb}cm, bb=${bb}kg, recommendedSize=${recommendedSize}. Provide fitScore, lightingFilter, fabricDrapeNote, and stylingVerdict (with all text values in natural Indonesian).`;

  try {
    const ai = new GoogleGenAI({ apiKey });

    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [
        {
          inlineData: {
            mimeType,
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
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            fitScore: {
              type: Type.NUMBER,
              description:
                "Overall outfit proportion and styling fit score from 0 to 100.",
            },
            lightingFilter: {
              type: Type.STRING,
              description:
                "Concise natural Indonesian label describing the ambient lighting in the photo (e.g., Cahaya Hangat Alami, Cahaya Studio Terang, Cahaya Sejuk Ruangan).",
            },
            fabricDrapeNote: {
              type: Type.STRING,
              description:
                "Natural Indonesian note describing how the fabric drapes and fits on the user body profile and recommendedSize.",
            },
            stylingVerdict: {
              type: Type.STRING,
              description:
                "Natural Indonesian stylist verdict (1-2 sentences) evaluating color harmony, silhouette proportion, and overall impression.",
            },
          },
          required: [
            "fitScore",
            "lightingFilter",
            "fabricDrapeNote",
            "stylingVerdict",
          ],
        },
        temperature: 0.35,
      },
    });

    const fallbackPartText =
      response.candidates?.[0]?.content?.parts
        ?.map((part) => (typeof part.text === "string" ? part.text : ""))
        .join("") ?? "";
    const rawText = stripJsonFences(response.text ?? fallbackPartText);

    if (!rawText) {
      const finishReason = response.candidates?.[0]?.finishReason;
      const safetyNote =
        finishReason && String(finishReason).toUpperCase().includes("SAFETY")
          ? "Permintaan ditolak oleh filter keamanan konten AI. Gunakan foto berdiri full-body dengan pencahayaan jelas dan pakaian sopan."
          : "Gemini AI belum mengembalikan hasil analisis untuk foto ini. Silakan coba kembali.";

      return Response.json({ error: safetyNote }, { status: 422 });
    }

    let parsed: Partial<GeminiTryOnResponsePayload>;
    try {
      parsed = JSON.parse(rawText) as Partial<GeminiTryOnResponsePayload>;
    } catch {
      return Response.json(
        {
          error:
            "Respons analisis dari Gemini AI tidak dapat dibaca. Silakan ulangi proses render sekali lagi.",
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
  } catch (err) {
    const mapped = mapGeminiErrorToIndonesian(err);
    return Response.json({ error: mapped.message }, { status: mapped.status });
  }
}
