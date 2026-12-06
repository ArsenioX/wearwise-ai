export interface GarmentPhotoLookupInput {
  name?: string;
  category?: string;
  color?: string;
  imageUrl?: string;
  // Optional Indonesian GarmentItem fields for direct compatibility
  nama?: string;
  kategori?: string;
  warnaNama?: string;
  warnaHex?: string;
  fotoUrl?: string;
  gunakanFotoAsli?: boolean;
}

const UNMATCHED_GARMENT_KEYWORDS = [
  "kacamata",
  "glasses",
  "sunglasses",
  "topi",
  "baseball",
  "cap",
  "hat",
  "jam tangan",
  "watch",
  "headset",
  "headphone",
  "earphone",
  "masker",
  "mask",
  "crocs",
  "clog",
  "hoodie",
  "fleece",
  "bomber",
  "pantofel",
  "derby",
  "loafer",
  "batik",
  "cardigan",
  "kardigan",
  "flanel",
  "kalung",
  "gelang",
  "sabuk",
  "ikat pinggang",
  "tas",
];

/**
 * Strictly maps a garment item 1-to-1 to its real studio photo in `/public/garments/`.
 * - Returns custom user-uploaded `data:image/...` URLs directly.
 * - Returns ONLY exact 1-to-1 `/garments/garment-1%20(...).jpg` matches.
 * - Returns `null` for any unmatched item (accessories, hats, glasses, watches,
 *   headsets, masks, Crocs, hoodies, bomber jackets, etc.) — NEVER falls back to blazer.
 */
export function getGarmentPhotoUrl(
  item: GarmentPhotoLookupInput | null | undefined
): string | null {
  if (!item) return null;

  // 1. Custom user-uploaded data URL (`data:image/...`)
  const explicitDataUrl = typeof item.imageUrl === "string" ? item.imageUrl.trim() : "";
  if (/^data:image\//i.test(explicitDataUrl)) {
    return explicitDataUrl;
  }

  const wardrobeFotoUrl =
    item.gunakanFotoAsli !== false && typeof item.fotoUrl === "string"
      ? item.fotoUrl.trim()
      : "";
  if (/^data:image\//i.test(wardrobeFotoUrl)) {
    return wardrobeFotoUrl;
  }

  // Normalize item fields (strip optional "[Simulasi]" prefix when simulated in wardrobe)
  const rawName = (item.name ?? item.nama ?? "")
    .replace(/^\[simulasi\]\s*/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

  const rawCategory = (item.category ?? item.kategori ?? "")
    .trim()
    .toLowerCase();

  const rawColor = `${item.color ?? ""} ${item.warnaNama ?? ""} ${item.warnaHex ?? ""}`
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

  if (!rawName) return null;

  // 2. Reject accessories and any known unmatched garment silhouettes immediately
  if (
    rawCategory === "aksesoris" ||
    rawCategory === "accessory" ||
    rawCategory === "accessories"
  ) {
    return null;
  }

  for (const blocked of UNMATCHED_GARMENT_KEYWORDS) {
    if (rawName.includes(blocked)) {
      return null;
    }
  }

  // 3. Exact 1-to-1 studio photo matches in `/public/garments/`

  // Blazer Kasual Abu-Abu -> /garments/garment-1%20(1).jpg
  if (
    rawName === "blazer kasual abu-abu" ||
    (rawName.includes("blazer") &&
      (rawName.includes("abu") ||
        rawColor.includes("abu") ||
        rawColor.includes("grey") ||
        rawColor.includes("gray") ||
        rawColor.includes("slate") ||
        rawColor.includes("#64748b")))
  ) {
    return "/garments/garment-1%20(1).jpg";
  }

  // Celana Chino Cream -> /garments/garment-1%20(2).jpg
  if (
    rawName === "celana chino cream" ||
    (rawName.includes("celana chino") &&
      (rawName.includes("cream") ||
        rawName.includes("krem") ||
        rawColor.includes("cream") ||
        rawColor.includes("krem") ||
        rawColor.includes("#e7d8c9")))
  ) {
    return "/garments/garment-1%20(2).jpg";
  }

  // Sandal Slide Hitam -> /garments/garment-1%20(3).jpg
  if (
    rawName === "sandal slide hitam" ||
    ((rawName.includes("sandal slide") ||
      (rawName.includes("sandal") && rawName.includes("slide"))) &&
      (rawName.includes("hitam") ||
        rawColor.includes("hitam") ||
        rawColor.includes("black") ||
        rawColor.includes("#1e293b") ||
        rawColor.includes("#0f172a")))
  ) {
    return "/garments/garment-1%20(3).jpg";
  }

  // Kemeja Oxford Putih -> /garments/garment-1%20(4).jpg
  if (
    rawName === "kemeja oxford putih" ||
    (rawName.includes("kemeja oxford") &&
      (rawName.includes("putih") ||
        rawColor.includes("putih") ||
        rawColor.includes("white") ||
        rawColor.includes("#ffffff") ||
        rawColor.includes("#f8fafc")))
  ) {
    return "/garments/garment-1%20(4).jpg";
  }

  // Celana Jeans Dark Blue -> /garments/garment-1%20(5).jpg
  if (
    rawName === "celana jeans dark blue" ||
    (rawName.includes("jeans") &&
      (rawName.includes("dark blue") ||
        rawName.includes("biru tua") ||
        rawColor.includes("dark blue") ||
        rawColor.includes("biru tua")))
  ) {
    return "/garments/garment-1%20(5).jpg";
  }

  // Sneakers Putih Klasik -> /garments/garment-1%20(6).jpg
  if (
    rawName === "sneakers putih klasik" ||
    (rawName.includes("sneakers") &&
      rawName.includes("klasik") &&
      (rawName.includes("putih") ||
        rawColor.includes("putih") ||
        rawColor.includes("white")))
  ) {
    return "/garments/garment-1%20(6).jpg";
  }

  // Kaos Polo Putih -> /garments/garment-1%20(8).jpg
  if (
    rawName === "kaos polo putih" ||
    (rawName.includes("polo") &&
      (rawName.includes("putih") ||
        rawColor.includes("putih") ||
        rawColor.includes("white")))
  ) {
    return "/garments/garment-1%20(8).jpg";
  }

  // Kaos Abu-Abu -> /garments/garment-1%20(7).jpg
  if (
    rawName === "kaos abu-abu" ||
    rawName === "kaos polos abu-abu" ||
    (rawName.includes("kaos") &&
      !rawName.includes("polo") &&
      (rawName.includes("abu-abu") ||
        rawName.includes("abu") ||
        rawColor.includes("abu-abu") ||
        rawColor.includes("abu")))
  ) {
    return "/garments/garment-1%20(7).jpg";
  }

  // Kaos Putih -> /garments/garment-1%20(9).jpg
  if (
    rawName === "kaos putih" ||
    rawName === "kaos polos putih" ||
    (rawName.includes("kaos") &&
      !rawName.includes("polo") &&
      (rawName.includes("putih") ||
        rawColor.includes("putih") ||
        rawColor.includes("white")))
  ) {
    return "/garments/garment-1%20(9).jpg";
  }

  // Kaos Oversized Hitam -> /garments/garment-1%20(10).jpg
  if (
    rawName === "kaos oversized hitam" ||
    rawName === "kaos hitam" ||
    rawName === "kaos polos hitam" ||
    (rawName.includes("kaos") &&
      !rawName.includes("polo") &&
      rawName.includes("oversized") &&
      (rawName.includes("hitam") ||
        rawColor.includes("hitam") ||
        rawColor.includes("black")))
  ) {
    return "/garments/garment-1%20(10).jpg";
  }

  // Celana Pendek -> /garments/garment-1%20(12).jpg
  if (
    rawName === "celana pendek" ||
    rawName.startsWith("celana pendek ")
  ) {
    return "/garments/garment-1%20(12).jpg";
  }

  // Sneakers Putih Sport -> /garments/garment-1%20(14).jpg
  if (
    rawName === "sneakers putih sport" ||
    (rawName.includes("sneakers") &&
      rawName.includes("sport") &&
      (rawName.includes("putih") ||
        rawColor.includes("putih") ||
        rawColor.includes("white")))
  ) {
    return "/garments/garment-1%20(14).jpg";
  }

  // Celana Bahan Hitam / Jeans Hitam -> /garments/garment-1%20(15).jpg
  if (
    rawName === "celana bahan hitam" ||
    rawName === "jeans hitam" ||
    rawName === "celana jeans hitam" ||
    ((rawName.includes("celana bahan") || rawName.includes("jeans")) &&
      (rawName.includes("hitam") ||
        rawColor.includes("hitam") ||
        rawColor.includes("black")))
  ) {
    return "/garments/garment-1%20(15).jpg";
  }

  // Celana Jeans Light Blue -> /garments/garment-1%20(16).jpg
  if (
    rawName === "celana jeans light blue" ||
    (rawName.includes("jeans") &&
      (rawName.includes("light blue") ||
        rawName.includes("biru muda") ||
        rawColor.includes("light blue") ||
        rawColor.includes("biru muda")))
  ) {
    return "/garments/garment-1%20(16).jpg";
  }

  // Strict null return: NEVER fall back to blazer (/garments/garment-1%20(1).jpg)
  return null;
}

/**
 * Converts a `/garments/...` URL returned by `getGarmentPhotoUrl` into its disk filename
 * inside `public/garments/`, or returns `null` if unmatched or a `data:image/` URL.
 */
export function getGarmentStudioFilename(
  item: GarmentPhotoLookupInput | null | undefined
): string | null {
  const url = getGarmentPhotoUrl(item);
  if (!url || !url.startsWith("/garments/")) return null;
  const encodedFile = url.slice("/garments/".length);
  return decodeURIComponent(encodedFile);
}
