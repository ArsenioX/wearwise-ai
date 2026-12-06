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

function sanitizeText(input: unknown, maxLen = 80): string {
  if (typeof input !== "string") return "";
  return input.replace(/[\r\n\t]+/g, " ").trim().slice(0, maxLen);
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

      return `${categoryLabel}: ${name} [exact color: ${colorSummary}, pattern: ${patternLabel}]`;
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
        "Kuota atau batas permintaan (rate limit) Gemini API sedang penuh. Silakan tunggu sekitar 30–60 detik lalu coba kembali, atau gunakan pratinjau Overlay Vektor.",
    };
  }

  if (
    statusMatch === 401 ||
    statusMatch === 403 ||
    upper.includes("API_KEY_INVALID") ||
    upper.includes("INVALID ARGUMENT") && upper.includes("API KEY") ||
    upper.includes("PERMISSION_DENIED") ||
    upper.includes("UNAUTHENTICATED")
  ) {
    return {
      status: 403,
      message:
        "Kunci API Gemini (GEMINI_API_KEY) tidak valid atau belum memiliki akses ke model gemini-2.5-flash-image. Periksa kembali konfigurasi .env.local Anda.",
    };
  }

  if (
    upper.includes("BILLING") ||
    upper.includes("FAILED_PRECONDITION")
  ) {
    return {
      status: 402,
      message:
        "Model generasi gambar Gemini memerlukan kuota aktif pada akun Google AI Studio / Cloud Anda. Sementara itu, pratinjau Overlay Vektor tetap dapat digunakan.",
    };
  }

  return {
    status: 500,
    message:
      "Gagal memproses render foto realistis melalui Gemini AI saat ini. Silakan periksa koneksi atau coba beberapa saat lagi.",
  };
}

export async function POST(request: Request) {
  if (!process.env.GEMINI_API_KEY || !process.env.GEMINI_API_KEY.trim()) {
    return Response.json(
      {
        error:
          "GEMINI_API_KEY belum dikonfigurasi di server. Tambahkan GEMINI_API_KEY pada file .env.local lalu muat ulang server untuk mengaktifkan Render Foto Realistis (Gemini AI).",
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

  // Guard excessively large payloads (> 6MB base64)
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
          "Daftar pakaian untuk dicoba masih kosong. Pastikan minimal terdapat Atasan dan Bawahan pada look ini.",
      },
      { status: 400 }
    );
  }

  const tbRaw = body.bodyProfile?.tb ?? body.tb;
  const bbRaw = body.bodyProfile?.bb ?? body.bb;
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
      body.bodyProfile?.recommendedSize ?? body.recommendedSize,
      10
    ) || "M";

  const formattedItems = formatItemsForPrompt(items);
  const sizeDescriptor = `${recommendedSize} (body profile: ${tb}cm, ${bb}kg)`;

  const strictHiddenPrompt = `Virtual try-on edit ONLY. Keep the person's face, facial features, expression, skin tone, hair, neck, hands, fingers, body pose, camera angle, lighting, and background 100% identical and untouched. Replace ONLY the clothing with: ${formattedItems}, tailored naturally to clothing size ${sizeDescriptor} with realistic fabric folds, texture, and natural shadows. Do NOT alter item colors. Do NOT add unlisted accessories, hats, bags, or extra objects.`;

  try {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash-image",
      contents: [
        {
          inlineData: {
            mimeType,
            data: cleanImageBase64,
          },
        },
        {
          text: strictHiddenPrompt,
        },
      ],
      config: {
        responseModalities: ["TEXT", "IMAGE"],
      },
    });

    const parts = response.candidates?.[0]?.content?.parts ?? [];
    const generatedPart = parts.find(
      (part) =>
        Boolean(part.inlineData?.data) &&
        (part.inlineData?.mimeType?.startsWith("image/") ?? true)
    );

    if (!generatedPart?.inlineData?.data) {
      const finishReason = response.candidates?.[0]?.finishReason;
      const safetyNote =
        finishReason && String(finishReason).toUpperCase().includes("SAFETY")
          ? "Permintaan ditolak oleh filter keamanan konten AI. Gunakan foto berdiri full-body dengan pencahayaan jelas dan pakaian sopan."
          : "Gemini AI belum berhasil menghasilkan gambar untuk foto ini. Pastikan seluruh tubuh terlihat jelas dan coba kembali.";

      return Response.json({ error: safetyNote }, { status: 422 });
    }

    const outMimeType = generatedPart.inlineData.mimeType || "image/png";
    const outBase64 = generatedPart.inlineData.data;

    return Response.json({
      generatedImageUrl: `data:${outMimeType};base64,${outBase64}`,
    });
  } catch (err) {
    const mapped = mapGeminiErrorToIndonesian(err);
    return Response.json({ error: mapped.message }, { status: mapped.status });
  }
}
