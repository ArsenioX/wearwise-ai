export interface PoseLandmarkLike {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
}

export interface PoseValidationResult {
  isValid: boolean;
  warningMessage: string | null;
}

export interface PreprocessedTryOnImage {
  dataUrl: string;
  imageBase64: string;
  mimeType: "image/jpeg";
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  averageLuminance: number;
  contrastStdDev: number;
  brightnessMultiplier: number;
  contrastMultiplier: number;
  wasEnhanced: boolean;
  photoKey: string;
}

export const MAX_TRYON_DIMENSION = 768;
export const TRYON_JPEG_QUALITY = 0.8;

const DARK_LUMINANCE_THRESHOLD = 110;
const LOW_CONTRAST_STDDEV_THRESHOLD = 42;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function buildTryOnCacheKey(photoKey: string, lookId: string): string {
  return `${photoKey}::${lookId}`;
}

/**
 * Generates a compact deterministic fingerprint for caching `photo + lookId`
 * in React state without duplicating large base64 strings as object keys.
 */
export function computePhotoKey(base64Data: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  const len = base64Data.length;
  const step = Math.max(1, Math.floor(len / 4096));

  for (let i = 0; i < len; i += step) {
    const code = base64Data.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }

  const part1 = (h1 >>> 0).toString(36);
  const part2 = (h2 >>> 0).toString(36);
  return `photo_${len}_${part1}_${part2}`;
}

function loadImageElement(
  source: string | File | Blob | HTMLImageElement
): Promise<{ img: HTMLImageElement; revokeUrl?: string }> {
  if (typeof HTMLImageElement !== "undefined" && source instanceof HTMLImageElement) {
    if (source.complete && (source.naturalWidth > 0 || source.width > 0)) {
      return Promise.resolve({ img: source });
    }
  }

  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.crossOrigin = "anonymous";

    let objectUrl: string | undefined;
    const srcUrl =
      typeof source === "string"
        ? source
        : source instanceof HTMLImageElement
          ? source.src
          : (objectUrl = URL.createObjectURL(source));

    img.onload = () => resolve({ img, revokeUrl: objectUrl });
    img.onerror = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      reject(new Error("Gagal memuat gambar untuk prapemrosesan."));
    };
    img.src = srcUrl;
  });
}

/**
 * Client-side HTML5 <canvas> image preprocessor before Gemini Virtual Try-On submission:
 * 1. Resizes longest dimension to max 768px while preserving aspect ratio.
 * 2. Computes average pixel luminance & contrast; subtly boosts brightness (1.15x–1.30x)
 *    and contrast when dark or low-contrast (`wasEnhanced: true`).
 * 3. Compresses output as `image/jpeg` at 0.80 quality to save image tokens & upload latency.
 */
export async function preprocessImageForTryOn(
  source: string | File | Blob | HTMLImageElement
): Promise<PreprocessedTryOnImage> {
  if (typeof document === "undefined") {
    throw new Error("Prapemrosesan gambar hanya tersedia di sisi browser (client-side).");
  }

  const { img, revokeUrl } = await loadImageElement(source);

  try {
    const originalWidth = Math.max(1, img.naturalWidth || img.width);
    const originalHeight = Math.max(1, img.naturalHeight || img.height);
    const longestSide = Math.max(originalWidth, originalHeight);

    const resizeScale =
      longestSide > MAX_TRYON_DIMENSION ? MAX_TRYON_DIMENSION / longestSide : 1;
    const width = Math.max(1, Math.round(originalWidth * resizeScale));
    const height = Math.max(1, Math.round(originalHeight * resizeScale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) {
      throw new Error("Gagal menginisialisasi konteks HTML5 Canvas.");
    }

    // Fill clean neutral backdrop so transparent PNGs do not turn black in JPEG export
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, width, height);

    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData.data;
    const pixelCount = width * height;

    // Pass 1: Compute average perceived luminance (ITU-R BT.601)
    let luminanceSum = 0;
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      luminanceSum += lum;
    }
    const averageLuminance = pixelCount > 0 ? luminanceSum / pixelCount : 128;

    // Pass 2: Compute global contrast (luminance standard deviation)
    let varianceSum = 0;
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const diff = lum - averageLuminance;
      varianceSum += diff * diff;
    }
    const contrastStdDev =
      pixelCount > 0 ? Math.sqrt(varianceSum / pixelCount) : 48;

    const isDark = averageLuminance < DARK_LUMINANCE_THRESHOLD;
    const isLowContrast = contrastStdDev < LOW_CONTRAST_STDDEV_THRESHOLD;
    const wasEnhanced = isDark || isLowContrast;

    let brightnessMultiplier = 1;
    let contrastMultiplier = 1;

    if (wasEnhanced) {
      // Subtly boost brightness strictly within 1.15x - 1.30x range
      const darknessRatio = isDark
        ? clamp(
            (DARK_LUMINANCE_THRESHOLD - averageLuminance) /
              DARK_LUMINANCE_THRESHOLD,
            0,
            1
          )
        : 0;
      brightnessMultiplier = Number(
        clamp(1.15 + darknessRatio * 0.15, 1.15, 1.3).toFixed(3)
      );

      // Subtly boost contrast (1.10x - 1.18x) to sharpen dim / flat webcam captures
      const flatnessRatio = isLowContrast
        ? clamp(
            (LOW_CONTRAST_STDDEV_THRESHOLD - contrastStdDev) /
              LOW_CONTRAST_STDDEV_THRESHOLD,
            0,
            1
          )
        : 0.25;
      contrastMultiplier = Number(
        clamp(1.1 + flatnessRatio * 0.08, 1.1, 1.18).toFixed(3)
      );

      for (let i = 0; i < data.length; i += 4) {
        for (let ch = 0; ch < 3; ch += 1) {
          const brightened = data[i + ch] * brightnessMultiplier;
          const contrasted =
            (brightened - 128) * contrastMultiplier + 128;
          data[i + ch] = clamp(Math.round(contrasted), 0, 255);
        }
      }

      ctx.putImageData(imageData, 0, 0);
    }

    const dataUrl = canvas.toDataURL("image/jpeg", TRYON_JPEG_QUALITY);
    const commaIdx = dataUrl.indexOf(",");
    const imageBase64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;

    return {
      dataUrl,
      imageBase64,
      mimeType: "image/jpeg",
      width,
      height,
      originalWidth,
      originalHeight,
      averageLuminance: Number(averageLuminance.toFixed(1)),
      contrastStdDev: Number(contrastStdDev.toFixed(1)),
      brightnessMultiplier,
      contrastMultiplier,
      wasEnhanced,
      photoKey: computePhotoKey(imageBase64),
    };
  } finally {
    if (revokeUrl) {
      URL.revokeObjectURL(revokeUrl);
    }
  }
}

/**
 * Validates that MediaPipe PoseLandmarker genuinely detected a human body pose
 * before calling the Gemini Virtual Try-On API.
 */
export function validatePoseLandmarks(
  landmarks: PoseLandmarkLike[] | null | undefined
): PoseValidationResult {
  const friendlyWarning =
    "Pose tubuh manusia belum terdeteksi pada foto ini. Pastikan Anda mengunggah foto seseorang berdiri menghadap kamera dengan pencahayaan cukup sebelum menggunakan Render Foto Realistis (Gemini AI).";

  if (!Array.isArray(landmarks) || landmarks.length < 25) {
    return {
      isValid: false,
      warningMessage: friendlyWarning,
    };
  }

  const leftShoulder = landmarks[11];
  const rightShoulder = landmarks[12];
  const nose = landmarks[0];
  const leftHip = landmarks[23];
  const rightHip = landmarks[24];

  const hasVisibleShoulders =
    Boolean(leftShoulder) &&
    Boolean(rightShoulder) &&
    (leftShoulder.visibility ?? 0) >= 0.35 &&
    (rightShoulder.visibility ?? 0) >= 0.35;

  if (!hasVisibleShoulders) {
    return {
      isValid: false,
      warningMessage: friendlyWarning,
    };
  }

  const shoulderSpan = Math.hypot(
    rightShoulder.x - leftShoulder.x,
    rightShoulder.y - leftShoulder.y
  );

  const hasSupportingTorsoOrHead =
    ((nose?.visibility ?? 0) >= 0.35) ||
    ((leftHip?.visibility ?? 0) >= 0.3 && (rightHip?.visibility ?? 0) >= 0.3);

  const inFrame =
    leftShoulder.x >= -0.1 &&
    leftShoulder.x <= 1.1 &&
    rightShoulder.x >= -0.1 &&
    rightShoulder.x <= 1.1 &&
    leftShoulder.y >= -0.1 &&
    leftShoulder.y <= 1.1 &&
    rightShoulder.y >= -0.1 &&
    rightShoulder.y <= 1.1;

  if (shoulderSpan < 0.035 || !hasSupportingTorsoOrHead || !inFrame) {
    return {
      isValid: false,
      warningMessage: friendlyWarning,
    };
  }

  return {
    isValid: true,
    warningMessage: null,
  };
}
