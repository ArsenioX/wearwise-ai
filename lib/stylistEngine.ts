import {
  getColorNameFromHex,
  isItemWeatherCompatible,
  type GarmentCategory,
  type GarmentItem,
  type MissingItemNeed,
  type OutfitScoreBreakdown,
  type WeatherCondition,
} from "@/context/WardrobeContext";

/* =========================================================================
 * TIPE DATA
 * ========================================================================= */

export type FormalityLevel = 1 | 2 | 3 | 4 | 5;
export type GayaTarget = "Smart Casual" | "Kasual Streetwear" | "Formal" | "Kasual";
export type ModeOuter = "wajib" | "opsional" | "tidak";

export interface StylistContext {
  acara: string;
  minFormalitas: FormalityLevel;
  wajibSepatuFormal: boolean;
  cuacaTarget: WeatherCondition;
  sumberCuaca: "teks" | "header";
  gaya: GayaTarget;
  budgetMax: number | null;
  tanpaBelanja: boolean;
  waktu: string | null;
  kataKunciTerdeteksi: string[];
  levelRelaksasi: number;
  catatanRelaksasi: string | null;
}

export interface OutfitSlot {
  peran: GarmentCategory;
  item: GarmentItem;
}

export interface OutfitCandidate {
  key: string;
  atasan: GarmentItem;
  bawahan: GarmentItem;
  outer: GarmentItem | null;
  alasKaki: GarmentItem | null;
  aksesoris: GarmentItem | null;
  slots: OutfitSlot[];
  rataFormalitas: number;
  subSkor: OutfitScoreBreakdown;
  skor: number;
  penjelasan: string[];
}

export interface RejectedItemInfo {
  item: GarmentItem;
  status: "ditolak" | "dilewati";
  alasan: string;
}

export interface SolverFailure {
  judul: string;
  alasan: string[];
  kebutuhan: MissingItemNeed[];
}

export interface SolverResult {
  konteks: StylistContext;
  solusi: OutfitCandidate[];
  totalKombinasiDievaluasi: number;
  totalKombinasiValid: number;
  itemDitolak: RejectedItemInfo[];
  modeOuter: ModeOuter;
  sertakanAksesoris: boolean;
  batasFormalitasItem: number;
  kegagalan: SolverFailure | null;
}

/* =========================================================================
 * UTILITAS
 * ========================================================================= */

export const BOBOT_SKOR = {
  C: 0.3,
  D: 0.25,
  W: 0.2,
  P: 0.15,
  R: 0.1,
} as const;

const clamp = (value: number, min = 0, max = 1): number =>
  Math.min(max, Math.max(min, value));

const toLevel = (value: number): FormalityLevel =>
  Math.min(5, Math.max(1, Math.round(value))) as FormalityLevel;

const mean = (values: number[]): number =>
  values.length === 0
    ? 0
    : values.reduce((total, value) => total + value, 0) / values.length;

const round2 = (value: number): number => Math.round(value * 100) / 100;

const notNull = <T,>(value: T | null): value is T => value !== null;

export function formatRupiah(value: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value);
}

/* =========================================================================
 * 1. EKSTRAKSI KONTEKS (SIMULASI OUTPUT LLM → JSON TERSTRUKTUR)
 * ========================================================================= */

interface AcaraRule {
  pola: RegExp;
  acara: (teks: string) => string;
  minFormalitas: FormalityLevel;
  gaya: GayaTarget;
}

const ACARA_RULES: AcaraRule[] = [
  {
    pola: /wawancara|interview/,
    acara: () => "Wawancara Kerja",
    minFormalitas: 4,
    gaya: "Formal",
  },
  {
    pola: /presentasi|sidang|seminar|pitching/,
    acara: (teks) =>
      /kuliah|kampus|kelas/.test(teks) ? "Presentasi Kuliah" : "Presentasi",
    minFormalitas: 3,
    gaya: "Smart Casual",
  },
  {
    pola: /kondangan|pernikahan|resepsi|gala|pesta/,
    acara: () => "Acara Formal",
    minFormalitas: 4,
    gaya: "Formal",
  },
  {
    pola: /rapat|meeting|kantor|ngantor/,
    acara: () => "Rapat / Kerja Kantor",
    minFormalitas: 3,
    gaya: "Smart Casual",
  },
  {
    pola: /hangout|nongkrong|ngopi|jalan-jalan|jalan santai|weekend|akhir pekan|\bmain\b/,
    acara: () => "Hangout Santai",
    minFormalitas: 1,
    gaya: "Kasual",
  },
  {
    pola: /kuliah|kampus|kelas/,
    acara: () => "Kuliah Harian",
    minFormalitas: 2,
    gaya: "Kasual",
  },
];

const GAYA_RULES: {
  pola: RegExp;
  gaya: GayaTarget;
  minFormalitas: FormalityLevel;
}[] = [
  { pola: /smart[\s-]?casual|semi[\s-]?formal/, gaya: "Smart Casual", minFormalitas: 3 },
  { pola: /streetwear|street style|\bstreet\b/, gaya: "Kasual Streetwear", minFormalitas: 1 },
  { pola: /\bformal\b/, gaya: "Formal", minFormalitas: 4 },
  { pola: /kasual|casual|santai|rileks|relax/, gaya: "Kasual", minFormalitas: 1 },
];

const CUACA_RULES: { pola: RegExp; cuaca: WeatherCondition }[] = [
  { pola: /hujan|gerimis|badai/, cuaca: "Hujan" },
  {
    pola: /ber-?ac\b|\bac\b|ruangan dingin|indoor|dalam ruangan/,
    cuaca: "Ruangan Ber-AC",
  },
  { pola: /mendung|berawan|teduh/, cuaca: "Mendung" },
  { pola: /terik|cerah|panas|matahari/, cuaca: "Cerah" },
];

const POLA_SEPATU_FORMAL =
  /pantofel|sepatu formal|sepatu kulit|loafer|derby|oxford shoes/;
const POLA_TANPA_BELANJA =
  /tanpa belanja|tidak (?:mau |ingin |perlu )?belanja|gak belanja|nggak belanja|no shopping|pakai yang ada/;

function parseBudget(teks: string): { nilai: number | null; cocokan: string | null } {
  const satuan = teks.match(/(\d+(?:[.,]\d+)?)\s*(rb|ribu|k|jt|juta)\b/);
  if (satuan) {
    const dasar = parseFloat(satuan[1].replace(",", "."));
    const pengali = satuan[2] === "jt" || satuan[2] === "juta" ? 1_000_000 : 1_000;
    return { nilai: Math.round(dasar * pengali), cocokan: satuan[0] };
  }
  const rupiah = teks.match(/rp\.?\s*(\d{1,3}(?:\.\d{3})+|\d+)/);
  if (rupiah) {
    return {
      nilai: parseInt(rupiah[1].replace(/\./g, ""), 10),
      cocokan: rupiah[0],
    };
  }
  return { nilai: null, cocokan: null };
}

export function parseStylistPrompt(
  input: string,
  cuacaAktif: WeatherCondition
): StylistContext {
  const teks = input.toLowerCase().trim();
  const kataKunci: string[] = [];

  const acaraRule = ACARA_RULES.find((rule) => rule.pola.test(teks)) ?? null;
  if (acaraRule) {
    const cocok = teks.match(acaraRule.pola);
    if (cocok) kataKunci.push(cocok[0]);
  }
  const acara = acaraRule ? acaraRule.acara(teks) : "Aktivitas Harian";

  const gayaRule = GAYA_RULES.find((rule) => rule.pola.test(teks)) ?? null;
  if (gayaRule) {
    const cocok = teks.match(gayaRule.pola);
    if (cocok) kataKunci.push(cocok[0]);
  }
  const gaya: GayaTarget = gayaRule
    ? gayaRule.gaya
    : acaraRule
    ? acaraRule.gaya
    : "Kasual";

  let minFormalitas: FormalityLevel = acaraRule ? acaraRule.minFormalitas : 2;
  if (gayaRule) {
    minFormalitas = toLevel(Math.max(minFormalitas, gayaRule.minFormalitas));
  }
  const formalitasEksplisit = teks.match(
    /formalitas\s*(?:minimal|min\.?|minimum)?\s*([1-5])/
  );
  if (formalitasEksplisit) {
    minFormalitas = toLevel(parseInt(formalitasEksplisit[1], 10));
    kataKunci.push(formalitasEksplisit[0]);
  }

  const sepatuCocok = teks.match(POLA_SEPATU_FORMAL);
  const wajibSepatuFormal = sepatuCocok !== null;
  if (sepatuCocok) kataKunci.push(sepatuCocok[0]);

  const cuacaRule = CUACA_RULES.find((rule) => rule.pola.test(teks)) ?? null;
  if (cuacaRule) {
    const cocok = teks.match(cuacaRule.pola);
    if (cocok) kataKunci.push(cocok[0]);
  }
  const cuacaTarget: WeatherCondition = cuacaRule ? cuacaRule.cuaca : cuacaAktif;

  const tanpaBelanjaCocok = teks.match(POLA_TANPA_BELANJA);
  const tanpaBelanja = tanpaBelanjaCocok !== null;
  if (tanpaBelanjaCocok) kataKunci.push(tanpaBelanjaCocok[0]);

  const budget = parseBudget(teks);
  if (budget.cocokan) kataKunci.push(budget.cocokan);
  const budgetMax = budget.nilai !== null ? budget.nilai : tanpaBelanja ? 0 : null;

  const waktuCocok = teks.match(/\b(pagi|siang|sore|malam)\b/);
  if (waktuCocok) kataKunci.push(waktuCocok[0]);

  return {
    acara,
    minFormalitas,
    wajibSepatuFormal,
    cuacaTarget,
    sumberCuaca: cuacaRule ? "teks" : "header",
    gaya,
    budgetMax,
    tanpaBelanja,
    waktu: waktuCocok ? waktuCocok[1] : null,
    kataKunciTerdeteksi: Array.from(new Set(kataKunci)),
    levelRelaksasi: 0,
    catatanRelaksasi: null,
  };
}

export function relaxStylistContext(
  konteks: StylistContext,
  level: number
): StylistContext {
  if (level <= 0) return konteks;
  const minBaru = toLevel(Math.max(1, konteks.minFormalitas - level));
  const catatan: string[] = [];
  if (minBaru !== konteks.minFormalitas) {
    catatan.push(
      `formalitas minimum diturunkan dari ${konteks.minFormalitas}/5 menjadi ${minBaru}/5`
    );
  }
  if (konteks.wajibSepatuFormal) {
    catatan.push("syarat wajib sepatu formal dinonaktifkan");
  }
  return {
    ...konteks,
    minFormalitas: minBaru,
    wajibSepatuFormal: false,
    levelRelaksasi: level,
    catatanRelaksasi:
      catatan.length > 0
        ? `Batasan dilonggarkan: ${catatan.join(", ")}.`
        : "Batasan sudah berada di tingkat paling longgar.",
  };
}

export function canRelaxFurther(konteks: StylistContext): boolean {
  return konteks.minFormalitas > 1 || konteks.wajibSepatuFormal;
}

/* =========================================================================
 * 2. ANALISIS WARNA (UNTUK SKOR C)
 * ========================================================================= */

type ColorClass = "netral" | "klasik" | "aksen";

const COLOR_CLASS_VALUE: Record<ColorClass, number> = {
  netral: 1,
  klasik: 0.9,
  aksen: 0.6,
};

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((char) => char + char)
          .join("")
      : clean;
  if (full.length !== 6 || Number.isNaN(parseInt(full, 16))) {
    return [128, 128, 128];
  }
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function rgbToHsl([red, green, blue]: [number, number, number]): {
  h: number;
  s: number;
  l: number;
} {
  const r = red / 255;
  const g = green / 255;
  const b = blue / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) {
      h = (g - b) / d + (g < b ? 6 : 0);
    } else if (max === g) {
      h = (b - r) / d + 2;
    } else {
      h = (r - g) / d + 4;
    }
    h *= 60;
  }
  return { h, s, l };
}

function classifyColor(hex: string): ColorClass {
  const { h, s, l } = rgbToHsl(hexToRgb(hex));
  if (s < 0.2 || l > 0.9 || l < 0.2) return "netral";
  if (h >= 20 && h <= 50 && l > 0.7) return "netral";
  if (h >= 200 && h <= 245 && l < 0.55) return "klasik";
  if (h >= 15 && h <= 40 && l < 0.4 && s < 0.5) return "klasik";
  return "aksen";
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * (r / 255) + 0.7152 * (g / 255) + 0.0722 * (b / 255);
}

interface ColorEvaluation {
  nilai: number;
  catatan: string;
}

function evaluateColor(
  atasan: GarmentItem,
  bawahan: GarmentItem,
  semua: GarmentItem[]
): ColorEvaluation {
  const kelas = semua.map((item) => classifyColor(item.warnaHex));
  let nilai = mean(kelas.map((k) => COLOR_CLASS_VALUE[k]));
  const catatan: string[] = [];

  const selisihTerang = Math.abs(
    luminance(atasan.warnaHex) - luminance(bawahan.warnaHex)
  );
  if (selisihTerang >= 0.3) {
    nilai += 0.08;
    catatan.push("kontras terang-gelap antara atasan dan bawahan membuat siluet tegas");
  } else if (selisihTerang < 0.12) {
    nilai -= 0.04;
    catatan.push("atasan dan bawahan bernada mirip (tone-on-tone)");
  }

  const jumlahAksen = kelas.filter((k) => k === "aksen").length;
  if (jumlahAksen > 1) {
    nilai -= 0.12 * (jumlahAksen - 1);
    catatan.push(`${jumlahAksen} warna aksen bersaing sehingga skor dikurangi`);
  }

  const jumlahBermotif = semua.filter((item) => item.motif !== "Polos").length;
  if (jumlahBermotif > 1) {
    nilai -= 0.2 * (jumlahBermotif - 1);
    catatan.push(`${jumlahBermotif} item bermotif berpotensi bertabrakan`);
  }

  const nama = semua.map((item) => item.nama.toLowerCase());
  const ada = (pola: RegExp) => nama.some((n) => pola.test(n));
  if (ada(/kaos|t-shirt|tee/) && ada(/celana bahan/)) {
    nilai -= 0.12;
    catatan.push("kaos dengan celana bahan kurang serasi secara karakter");
  }
  if (ada(/hoodie/) && (ada(/celana bahan/) || ada(/blazer/))) {
    nilai -= 0.15;
    catatan.push("hoodie kurang serasi dengan item formal");
  }
  if (ada(/blazer/) && ada(/kaos|t-shirt|tee/)) {
    nilai -= 0.05;
  }
  if (ada(/kemeja/) && ada(/chino/)) {
    nilai += 0.03;
    catatan.push("kemeja dan chino adalah pasangan klasik smart casual");
  }

  const namaWarna = Array.from(
    new Set(semua.map((item) => getColorNameFromHex(item.warnaHex, item.warnaNama)))
  );
  const dominanNetral = kelas.every((k) => k !== "aksen");
  const kalimatPalet = `Palet ${namaWarna.join(", ")} ${
    dominanNetral
      ? "didominasi warna netral/klasik sehingga mudah dipadukan"
      : "memuat warna aksen yang perlu diseimbangkan"
  }`;

  return {
    nilai: clamp(nilai),
    catatan: catatan.length > 0 ? `${kalimatPalet}; ${catatan.join("; ")}.` : `${kalimatPalet}.`,
  };
}

/* =========================================================================
 * 3. PREFERENSI GAYA (UNTUK SKOR P)
 * ========================================================================= */

const STYLE_AFFINITY: Record<GayaTarget, { pola: RegExp; skor: number }[]> = {
  "Kasual Streetwear": [
    { pola: /kaos|t-shirt|tee|oversized/, skor: 1 },
    { pola: /jeans|denim/, skor: 1 },
    { pola: /sneaker/, skor: 1 },
    { pola: /kacamata|topi|cap/, skor: 1 },
    { pola: /hoodie|bomber|fleece/, skor: 0.9 },
    { pola: /chino/, skor: 0.8 },
    { pola: /kemeja/, skor: 0.5 },
    { pola: /blazer|jas/, skor: 0.2 },
    { pola: /bahan|pantofel/, skor: 0.2 },
  ],
  Kasual: [
    { pola: /jeans|denim/, skor: 1 },
    { pola: /sneaker/, skor: 1 },
    { pola: /kaos|t-shirt|tee|oversized/, skor: 0.9 },
    { pola: /chino/, skor: 0.9 },
    { pola: /hoodie|fleece/, skor: 0.9 },
    { pola: /kacamata|topi|cap/, skor: 0.9 },
    { pola: /bomber/, skor: 0.85 },
    { pola: /kemeja/, skor: 0.7 },
    { pola: /bahan|pantofel/, skor: 0.4 },
    { pola: /blazer|jas/, skor: 0.4 },
  ],
  "Smart Casual": [
    { pola: /kemeja/, skor: 1 },
    { pola: /chino/, skor: 1 },
    { pola: /blazer|jas/, skor: 0.9 },
    { pola: /loafer|pantofel/, skor: 0.9 },
    { pola: /sneaker/, skor: 0.8 },
    { pola: /bahan/, skor: 0.75 },
    { pola: /jeans|denim/, skor: 0.7 },
    { pola: /bomber/, skor: 0.6 },
    { pola: /kacamata/, skor: 0.6 },
    { pola: /kaos|t-shirt|tee|oversized/, skor: 0.4 },
    { pola: /hoodie|fleece/, skor: 0.2 },
  ],
  Formal: [
    { pola: /kemeja/, skor: 1 },
    { pola: /bahan/, skor: 1 },
    { pola: /blazer|jas/, skor: 1 },
    { pola: /pantofel|loafer|sepatu formal|sepatu kulit|derby/, skor: 1 },
    { pola: /chino/, skor: 0.6 },
    { pola: /kacamata/, skor: 0.3 },
    { pola: /sneaker/, skor: 0.2 },
    { pola: /jeans|denim/, skor: 0.2 },
    { pola: /bomber/, skor: 0.2 },
    { pola: /kaos|t-shirt|tee|oversized/, skor: 0.1 },
    { pola: /hoodie|fleece/, skor: 0.05 },
  ],
};

const GAYA_IDEAL_FORMALITAS: Record<GayaTarget, number> = {
  "Kasual Streetwear": 1.5,
  Kasual: 2,
  "Smart Casual": 3.5,
  Formal: 4.5,
};

function styleAffinity(item: GarmentItem, gaya: GayaTarget): number {
  const nama = item.nama.toLowerCase();
  const aturan = STYLE_AFFINITY[gaya].find((rule) => rule.pola.test(nama));
  if (aturan) return aturan.skor;
  return clamp(1 - Math.abs(item.formalitas - GAYA_IDEAL_FORMALITAS[gaya]) / 4);
}

/* =========================================================================
 * 4. CONSTRAINT SOLVER DETERMINISTIK
 * ========================================================================= */

function tentukanModeOuter(konteks: StylistContext): ModeOuter {
  if (
    konteks.cuacaTarget === "Hujan" ||
    konteks.cuacaTarget === "Ruangan Ber-AC" ||
    konteks.minFormalitas >= 4
  ) {
    return "wajib";
  }
  if (konteks.cuacaTarget === "Mendung" || konteks.minFormalitas === 3) {
    return "opsional";
  }
  return "tidak";
}

function alasanOuter(konteks: StylistContext): string {
  if (konteks.cuacaTarget === "Hujan") return "melindungi dari hujan";
  if (konteks.cuacaTarget === "Ruangan Ber-AC") return "menjaga tubuh tetap hangat di ruangan ber-AC";
  if (konteks.minFormalitas >= 4) return `menegaskan kesan formal untuk ${konteks.acara}`;
  if (konteks.cuacaTarget === "Mendung") return "menambah lapisan pada cuaca mendung sekaligus menaikkan kesan rapi";
  return "menambah kesan rapi";
}

interface KandidatInput {
  konteks: StylistContext;
  atasan: GarmentItem;
  bawahan: GarmentItem;
  outer: GarmentItem | null;
  alasKaki: GarmentItem | null;
  aksesoris: GarmentItem | null;
  rataFormalitas: number;
  aksesorisTersedia: boolean;
}

function nilaiKandidat(input: KandidatInput): OutfitCandidate {
  const { konteks, atasan, bawahan, outer, alasKaki, aksesoris, rataFormalitas } = input;
  const cuaca = konteks.cuacaTarget;

  const slots: OutfitSlot[] = [
    outer ? { peran: "Outer" as GarmentCategory, item: outer } : null,
    { peran: "Atasan" as GarmentCategory, item: atasan },
    { peran: "Bawahan" as GarmentCategory, item: bawahan },
    alasKaki ? { peran: "Alas Kaki" as GarmentCategory, item: alasKaki } : null,
    aksesoris ? { peran: "Aksesoris" as GarmentCategory, item: aksesoris } : null,
  ].filter(notNull);
  const semua = slots.map((slot) => slot.item);

  // C — Kompatibilitas Warna & Item
  const warna = evaluateColor(atasan, bawahan, semua);
  const C = warna.nilai;

  // D — Kesesuaian Acara / Formalitas
  const D = clamp(1 - (rataFormalitas - konteks.minFormalitas) * 0.25, 0.3, 1);

  // W — Kesesuaian Cuaca
  const kurangPas = semua.filter((item) => !isItemWeatherCompatible(item, cuaca));
  let W = mean(semua.map((item) => (isItemWeatherCompatible(item, cuaca) ? 1 : 0.4)));
  const tanpaPelindungUv =
    cuaca === "Cerah" && input.aksesorisTersedia && aksesoris === null;
  if (tanpaPelindungUv) W -= 0.1;
  if ((cuaca === "Hujan" || cuaca === "Ruangan Ber-AC") && outer === null) W -= 0.15;
  W = clamp(W);

  // P — Preferensi Gaya
  const P = clamp(mean(semua.map((item) => styleAffinity(item, konteks.gaya))));

  // R — Proporsi Koleksi Pribadi (seluruh item berasal dari lemari pengguna)
  const R = 1;

  const skor = Math.round(
    100 * (BOBOT_SKOR.C * C + BOBOT_SKOR.D * D + BOBOT_SKOR.W * W + BOBOT_SKOR.P * P + BOBOT_SKOR.R * R)
  );

  const intiDeskripsi = [atasan, bawahan, outer, alasKaki]
    .filter(notNull)
    .map((item) => `${item.nama} (${item.formalitas}/5)`)
    .join(" + ");

  const penjelasan: string[] = [];
  penjelasan.push(
    `${intiDeskripsi} menghasilkan rata-rata formalitas ${rataFormalitas.toFixed(
      1
    )}/5 — memenuhi syarat minimum ${konteks.minFormalitas}/5 untuk ${konteks.acara}.`
  );
  if (kurangPas.length === 0) {
    penjelasan.push(
      `Seluruh ${semua.length} item terpilih ditandai cocok untuk cuaca ${cuaca} pada atribut lemari Anda.`
    );
  } else {
    penjelasan.push(
      `${kurangPas.map((item) => item.nama).join(", ")} kurang ideal untuk cuaca ${cuaca}, sehingga skor W dikurangi.`
    );
  }
  if (outer) {
    penjelasan.push(`${outer.nama} ditambahkan sebagai outer untuk ${alasanOuter(konteks)}.`);
  }
  if (aksesoris) {
    penjelasan.push(
      `${aksesoris.nama} melindungi mata dari terik matahari pada cuaca ${cuaca}.`
    );
  } else if (tanpaPelindungUv) {
    penjelasan.push(
      `Varian ini tidak memakai aksesoris pelindung UV yang tersedia di lemari, sehingga skor W sedikit lebih rendah.`
    );
  }
  penjelasan.push(warna.catatan);
  if (alasKaki && konteks.levelRelaksasi > 0 && alasKaki.formalitas < 4 && konteks.acara === "Wawancara Kerja") {
    penjelasan.push(
      `${alasKaki.nama} (${alasKaki.formalitas}/5) dipakai sebagai kompromi karena lemari belum memiliki sepatu formal.`
    );
  }
  penjelasan.push(
    `Kecocokan gaya ${konteks.gaya}: ${Math.round(P * 100)}% berdasarkan karakter tiap item. Seluruh item 100% milik Anda sendiri.`
  );

  return {
    key: [atasan.id, bawahan.id, outer?.id ?? "-", alasKaki?.id ?? "-", aksesoris?.id ?? "-"].join("|"),
    atasan,
    bawahan,
    outer,
    alasKaki,
    aksesoris,
    slots,
    rataFormalitas: round2(rataFormalitas),
    subSkor: { C: round2(C), D: round2(D), W: round2(W), P: round2(P), R },
    skor,
    penjelasan,
  };
}

interface DiagnosaInput {
  konteks: StylistContext;
  floor: number;
  modeOuter: ModeOuter;
  atasanAll: GarmentItem[];
  atasanC: GarmentItem[];
  bawahanAll: GarmentItem[];
  bawahanC: GarmentItem[];
  outerAll: GarmentItem[];
  outerC: GarmentItem[];
  alasKakiAll: GarmentItem[];
  alasKakiC: GarmentItem[];
  gagalRataRata: number;
}

function daftarItem(items: GarmentItem[]): string {
  return items.length > 0
    ? items.map((item) => `${item.nama} (${item.formalitas}/5)`).join(", ")
    : "tidak ada";
}

function diagnosaKegagalan(input: DiagnosaInput): SolverFailure {
  const { konteks, floor, modeOuter } = input;
  const alasan: string[] = [];
  const kebutuhan: MissingItemNeed[] = [];
  const warnaNetral = ["Hitam", "Putih", "Navy", "Abu-Abu"];

  if (konteks.wajibSepatuFormal && input.alasKakiC.length === 0) {
    alasan.push(
      `Koleksi Anda belum memiliki Alas Kaki dengan formalitas ≥ 4/5 untuk ${konteks.acara}.`
    );
    alasan.push(`Alas kaki yang tersedia di lemari: ${daftarItem(input.alasKakiAll)}.`);
    kebutuhan.push({
      kategori: "Alas Kaki",
      namaKebutuhan: "Sepatu Pantofel / Oxford Kulit",
      minFormalitas: 4,
      warnaDisarankan: ["Hitam", "Cokelat Espresso"],
      kataKunci: ["pantofel", "sepatu formal", "kulit"],
      alasan: "Permintaan Anda mewajibkan sepatu formal (pantofel).",
    });
  } else if (input.alasKakiAll.length > 0 && input.alasKakiC.length === 0) {
    alasan.push(
      `Tidak ada Alas Kaki dengan formalitas ≥ ${floor}/5 untuk ${konteks.acara}. Tersedia: ${daftarItem(
        input.alasKakiAll
      )}.`
    );
    kebutuhan.push({
      kategori: "Alas Kaki",
      namaKebutuhan: floor >= 3 ? "Sepatu Loafers / Pantofel" : "Sepatu Kasual Serbaguna",
      minFormalitas: floor,
      warnaDisarankan: ["Hitam", "Cokelat Espresso"],
      kataKunci: floor >= 3 ? ["loafers", "pantofel"] : ["sepatu kasual", "sneakers"],
      alasan: `Alas kaki minimal formalitas ${floor}/5.`,
    });
  }

  if (input.atasanC.length === 0) {
    alasan.push(
      `Tidak ada Atasan dengan formalitas ≥ ${floor}/5. Tersedia: ${daftarItem(input.atasanAll)}.`
    );
    kebutuhan.push({
      kategori: "Atasan",
      namaKebutuhan: floor >= 3 ? "Kemeja Formal Polos" : "Atasan Kasual Polos",
      minFormalitas: floor,
      warnaDisarankan: warnaNetral,
      kataKunci: floor >= 3 ? ["kemeja formal", "kemeja polos"] : ["kaos polos", "polo"],
      alasan: `Atasan minimal formalitas ${floor}/5.`,
    });
  }

  if (input.bawahanC.length === 0) {
    alasan.push(
      `Tidak ada Bawahan dengan formalitas ≥ ${floor}/5. Tersedia: ${daftarItem(input.bawahanAll)}.`
    );
    kebutuhan.push({
      kategori: "Bawahan",
      namaKebutuhan: floor >= 3 ? "Celana Bahan / Chino Rapi" : "Celana Kasual",
      minFormalitas: floor,
      warnaDisarankan: ["Hitam", "Navy", "Cream"],
      kataKunci: floor >= 3 ? ["celana bahan", "chino"] : ["jeans", "celana kasual"],
      alasan: `Bawahan minimal formalitas ${floor}/5.`,
    });
  }

  if (modeOuter === "wajib" && input.outerC.length === 0) {
    alasan.push(
      `Kondisi ini membutuhkan Outer untuk ${alasanOuter(konteks)}, namun tidak ada outer dengan formalitas ≥ ${floor}/5. Tersedia: ${daftarItem(
        input.outerAll
      )}.`
    );
    kebutuhan.push({
      kategori: "Outer",
      namaKebutuhan:
        konteks.minFormalitas >= 4
          ? "Blazer Formal"
          : konteks.cuacaTarget === "Hujan"
          ? "Jaket Tahan Air"
          : "Cardigan / Jaket Ringan",
      minFormalitas: floor,
      warnaDisarankan: ["Navy", "Abu-Abu", "Hitam"],
      kataKunci: konteks.minFormalitas >= 4 ? ["blazer"] : ["jaket", "cardigan"],
      alasan: `Outer diperlukan untuk ${alasanOuter(konteks)}.`,
    });
  }

  if (kebutuhan.length === 0 && input.gagalRataRata > 0) {
    alasan.push(
      `${input.gagalRataRata} kombinasi gugur karena rata-rata formalitas berada di bawah ${konteks.minFormalitas}/5.`
    );
    const maks = (items: GarmentItem[]) =>
      items.length > 0 ? Math.max(...items.map((item) => item.formalitas)) : 0;
    const slotTerlemah = [
      { kategori: "Atasan" as GarmentCategory, nilai: maks(input.atasanC) },
      { kategori: "Bawahan" as GarmentCategory, nilai: maks(input.bawahanC) },
      { kategori: "Alas Kaki" as GarmentCategory, nilai: maks(input.alasKakiC) },
    ]
      .filter((slot) => slot.nilai > 0)
      .sort((a, b) => a.nilai - b.nilai)[0];
    if (slotTerlemah) {
      kebutuhan.push({
        kategori: slotTerlemah.kategori,
        namaKebutuhan: `${slotTerlemah.kategori} dengan formalitas ≥ ${konteks.minFormalitas}/5`,
        minFormalitas: konteks.minFormalitas,
        warnaDisarankan: warnaNetral,
        kataKunci: [slotTerlemah.kategori.toLowerCase(), "formal"],
        alasan: `Item ${slotTerlemah.kategori.toLowerCase()} paling formal di lemari hanya ${slotTerlemah.nilai}/5.`,
      });
    }
  }

  if (alasan.length === 0) {
    alasan.push("Lemari belum memiliki pasangan Atasan + Bawahan yang lengkap.");
  }

  return {
    judul:
      kebutuhan.length > 0
        ? `Lemari belum memiliki ${kebutuhan[0].namaKebutuhan}`
        : "Tidak ada kombinasi outfit yang valid",
    alasan,
    kebutuhan,
  };
}

export function solveOutfits(
  konteks: StylistContext,
  wardrobe: GarmentItem[]
): SolverResult {
  const minF = konteks.minFormalitas;
  const floor = Math.max(1, minF - 1);
  const modeOuter = tentukanModeOuter(konteks);
  const sertakanAksesoris = konteks.cuacaTarget === "Cerah";
  const itemDitolak: RejectedItemInfo[] = [];

  const byKategori = (kategori: GarmentCategory) =>
    wardrobe.filter((item) => item.kategori === kategori);
  const atasanAll = byKategori("Atasan");
  const bawahanAll = byKategori("Bawahan");
  const outerAll = byKategori("Outer");
  const alasKakiAll = byKategori("Alas Kaki");
  const aksesorisAll = byKategori("Aksesoris");

  const saringFormalitas = (items: GarmentItem[]) =>
    items.filter((item) => {
      if (item.formalitas >= floor) return true;
      itemDitolak.push({
        item,
        status: "ditolak",
        alasan: `Formalitas ${item.formalitas}/5 di bawah batas item kunci ${floor}/5 untuk ${konteks.acara}.`,
      });
      return false;
    });

  const atasanC = saringFormalitas(atasanAll);
  const bawahanC = saringFormalitas(bawahanAll);

  let outerC: GarmentItem[] = [];
  if (modeOuter === "tidak") {
    outerAll.forEach((item) =>
      itemDitolak.push({
        item,
        status: "dilewati",
        alasan: `Outer tidak diperlukan untuk cuaca ${konteks.cuacaTarget} dengan formalitas minimum ${minF}/5.`,
      })
    );
  } else {
    outerC = saringFormalitas(outerAll);
  }

  const alasKakiC = alasKakiAll.filter((item) => {
    if (konteks.wajibSepatuFormal && item.formalitas < 4) {
      itemDitolak.push({
        item,
        status: "ditolak",
        alasan: `Syarat sepatu formal aktif: butuh formalitas ≥ 4/5, item ini hanya ${item.formalitas}/5.`,
      });
      return false;
    }
    if (item.formalitas < floor) {
      itemDitolak.push({
        item,
        status: "ditolak",
        alasan: `Formalitas ${item.formalitas}/5 di bawah batas item kunci ${floor}/5 untuk ${konteks.acara}.`,
      });
      return false;
    }
    return true;
  });

  let aksesorisC: GarmentItem[] = [];
  if (!sertakanAksesoris) {
    aksesorisAll.forEach((item) =>
      itemDitolak.push({
        item,
        status: "dilewati",
        alasan: `Aksesoris pelindung hanya disertakan otomatis pada cuaca Cerah (target: ${konteks.cuacaTarget}).`,
      })
    );
  } else {
    aksesorisC = aksesorisAll.filter((item) => {
      if (isItemWeatherCompatible(item, konteks.cuacaTarget)) return true;
      itemDitolak.push({
        item,
        status: "dilewati",
        alasan: `Tidak ditandai cocok untuk cuaca ${konteks.cuacaTarget}.`,
      });
      return false;
    });
  }

  const idSet = (items: GarmentItem[]) => new Set(items.map((item) => item.id));
  const atasanOk = idSet(atasanC);
  const bawahanOk = idSet(bawahanC);
  const outerOk = idSet(outerC);
  const alasKakiOk = idSet(alasKakiC);
  const aksesorisOk = idSet(aksesorisC);

  const outerOpsi: (GarmentItem | null)[] =
    modeOuter === "wajib" ? outerAll : modeOuter === "opsional" ? [null, ...outerAll] : [null];
  const alasKakiOpsi: (GarmentItem | null)[] =
    alasKakiAll.length === 0 && !konteks.wajibSepatuFormal ? [null] : alasKakiAll;
  const aksesorisOpsi: (GarmentItem | null)[] = sertakanAksesoris
    ? [null, ...aksesorisAll]
    : [null];

  let totalKombinasiDievaluasi = 0;
  let gagalRataRata = 0;
  const valid: OutfitCandidate[] = [];

  for (const atasan of atasanAll) {
    for (const bawahan of bawahanAll) {
      for (const outer of outerOpsi) {
        for (const alasKaki of alasKakiOpsi) {
          for (const aksesoris of aksesorisOpsi) {
            totalKombinasiDievaluasi += 1;
            if (!atasanOk.has(atasan.id) || !bawahanOk.has(bawahan.id)) continue;
            if (outer && !outerOk.has(outer.id)) continue;
            if (alasKaki && !alasKakiOk.has(alasKaki.id)) continue;
            if (aksesoris && !aksesorisOk.has(aksesoris.id)) continue;

            const inti = [atasan, bawahan, outer, alasKaki].filter(notNull);
            const rataFormalitas = mean(inti.map((item) => item.formalitas));
            if (rataFormalitas + 1e-9 < minF) {
              gagalRataRata += 1;
              continue;
            }

            valid.push(
              nilaiKandidat({
                konteks,
                atasan,
                bawahan,
                outer,
                alasKaki,
                aksesoris,
                rataFormalitas,
                aksesorisTersedia: aksesorisC.length > 0,
              })
            );
          }
        }
      }
    }
  }

  const urut = [...valid].sort(
    (a, b) =>
      b.skor - a.skor ||
      b.subSkor.D - a.subSkor.D ||
      b.subSkor.C - a.subSkor.C ||
      a.key.localeCompare(b.key)
  );

  const kunciInti = (kandidat: OutfitCandidate) =>
    [kandidat.atasan.id, kandidat.bawahan.id, kandidat.outer?.id ?? "-", kandidat.alasKaki?.id ?? "-"].join("|");

  const solusi: OutfitCandidate[] = [];
  for (const kandidat of urut) {
    if (solusi.length >= 3) break;
    if (solusi.some((terpilih) => kunciInti(terpilih) === kunciInti(kandidat))) continue;
    solusi.push(kandidat);
  }

  const kegagalan =
    valid.length === 0
      ? diagnosaKegagalan({
          konteks,
          floor,
          modeOuter,
          atasanAll,
          atasanC,
          bawahanAll,
          bawahanC,
          outerAll,
          outerC,
          alasKakiAll,
          alasKakiC,
          gagalRataRata,
        })
      : null;

  return {
    konteks,
    solusi,
    totalKombinasiDievaluasi,
    totalKombinasiValid: valid.length,
    itemDitolak,
    modeOuter,
    sertakanAksesoris,
    batasFormalitasItem: floor,
    kegagalan,
  };
}
