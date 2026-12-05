"use client";

import React, {
  createContext,
  useContext,
  useState,
  useCallback,
  useSyncExternalStore,
} from "react";

export type GarmentCategory =
  | "Atasan"
  | "Bawahan"
  | "Outer"
  | "Alas Kaki"
  | "Aksesoris";
export type GarmentPattern = "Polos" | "Garis" | "Kotak-kotak";
export type WeatherCondition =
  | "Cerah"
  | "Mendung"
  | "Hujan"
  | "Ruangan Ber-AC";
export type ActiveTab = "lemari" | "stylist" | "studio3d" | "shopping";

export interface GarmentItem {
  id: string;
  nama: string;
  kategori: GarmentCategory;
  warnaHex: string;
  warnaNama?: string;
  motif: GarmentPattern;
  formalitas: 1 | 2 | 3 | 4 | 5;
  cuaca: WeatherCondition[];
  fotoUrl?: string;
  gunakanFotoAsli?: boolean;
  createdAt: string;
}

export interface OutfitScoreBreakdown {
  C: number;
  D: number;
  W: number;
  P: number;
  R: number;
}

export interface SelectedOutfitSlot {
  peran: GarmentCategory;
  item: GarmentItem;
}

export interface SelectedOutfit {
  id: string;
  peringkat: number;
  skor: number;
  subSkor: OutfitScoreBreakdown;
  slots: SelectedOutfitSlot[];
  rataFormalitas: number;
  acara: string;
  gaya: string;
  cuacaTarget: WeatherCondition;
  penjelasan: string[];
  mode: "visualisasi" | "pakai-langsung";
  promptAsli: string;
  createdAt: string;
}

export interface MissingItemNeed {
  kategori: GarmentCategory;
  namaKebutuhan: string;
  minFormalitas: number;
  warnaDisarankan: string[];
  kataKunci: string[];
  alasan: string;
}

export interface MissingRequirement {
  acara: string;
  gaya: string;
  cuacaTarget: WeatherCondition;
  minFormalitas: number;
  budgetMax: number | null;
  tanpaBelanja: boolean;
  alasanUtama: string;
  kebutuhan: MissingItemNeed[];
  promptAsli: string;
  createdAt: string;
}

export interface WeatherSimulation {
  id: WeatherCondition;
  label: string;
  lokasi: string;
  suhu: string;
  deskripsi: string;
}

export const WEATHER_OPTIONS: WeatherSimulation[] = [
  {
    id: "Cerah",
    label: "Jakarta • 29°C Cerah",
    lokasi: "Jakarta",
    suhu: "29°C",
    deskripsi: "Cerah hangat — pilih bahan adem dan menyerap keringat.",
  },
  {
    id: "Mendung",
    label: "Jakarta • 26°C Mendung",
    lokasi: "Jakarta",
    suhu: "26°C",
    deskripsi: "Berawan sejuk — nyaman untuk padu padan kasual maupun ringan.",
  },
  {
    id: "Hujan",
    label: "Jakarta • 24°C Hujan",
    lokasi: "Jakarta",
    suhu: "24°C",
    deskripsi: "Hujan lembap — disarankan memakai outer pelindung.",
  },
  {
    id: "Ruangan Ber-AC",
    label: "Jakarta • 20°C Ruangan Ber-AC",
    lokasi: "Jakarta",
    suhu: "20°C",
    deskripsi: "Indoor sejuk — cocok untuk blazer, kemeja, atau jaket ringan.",
  },
];

export const ALL_WEATHER: WeatherCondition[] = [
  "Cerah",
  "Mendung",
  "Hujan",
  "Ruangan Ber-AC",
];

export const FORMALITY_LABELS: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: "Santai",
  2: "Kasual",
  3: "Smart Casual",
  4: "Semi-Formal",
  5: "Formal",
};

export const COLOR_PRESETS: { nama: string; hex: string }[] = [
  { nama: "Putih Bersih", hex: "#FFFFFF" },
  { nama: "Putih Gading", hex: "#F8FAFC" },
  { nama: "Hitam Arang", hex: "#1E293B" },
  { nama: "Hitam Pekat", hex: "#0F172A" },
  { nama: "Charcoal", hex: "#334155" },
  { nama: "Abu-Abu Slate", hex: "#64748B" },
  { nama: "Cream Chino", hex: "#E7D8C9" },
  { nama: "Navy Klasik", hex: "#1E3A8A" },
  { nama: "Biru Denim", hex: "#1D4ED8" },
  { nama: "Emerald Tua", hex: "#0F5132" },
  { nama: "Hijau Sage", hex: "#6B8E78" },
  { nama: "Cokelat Espresso", hex: "#5C4033" },
  { nama: "Terracotta", hex: "#B45309" },
];

export function getColorNameFromHex(hex: string, customName?: string): string {
  if (customName && customName.trim().length > 0) return customName;
  const normalized = hex.trim().toUpperCase();
  const exact = COLOR_PRESETS.find((c) => c.hex.toUpperCase() === normalized);
  if (exact) return exact.nama;

  const parseHex = (h: string) => {
    const clean = h.replace("#", "");
    if (clean.length !== 6) return [128, 128, 128];
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  };
  const [r1, g1, b1] = parseHex(normalized);
  let bestName = normalized;
  let bestDist = Infinity;
  for (const preset of COLOR_PRESETS) {
    const [r2, g2, b2] = parseHex(preset.hex);
    const dist = (r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2;
    if (dist < bestDist) {
      bestDist = dist;
      bestName = preset.nama;
    }
  }
  return bestDist < 4500 ? bestName : normalized;
}

export function formatWeatherList(cuaca: WeatherCondition[]): string {
  const unique = Array.from(new Set(cuaca));
  if (unique.length >= 4) return "Semua Cuaca";
  if (unique.length === 0) return "Semua Cuaca";
  return unique
    .map((c) => (c === "Ruangan Ber-AC" ? "AC" : c))
    .join(" / ");
}

export function isItemWeatherCompatible(
  item: Pick<GarmentItem, "cuaca">,
  cuacaAktif: WeatherCondition
): boolean {
  if (!Array.isArray(item.cuaca) || item.cuaca.length === 0) return true;
  const rawList = item.cuaca as string[];
  if (
    rawList.length >= 4 ||
    rawList.includes("Semua") ||
    rawList.includes("Semua Cuaca")
  ) {
    return true;
  }
  if (rawList.includes(cuacaAktif)) return true;
  if (cuacaAktif === "Ruangan Ber-AC" && rawList.includes("AC")) return true;
  return false;
}

export const INITIAL_WARDROBE_ITEMS: GarmentItem[] = [
  {
    id: "item-1",
    nama: "Kemeja Oxford Putih",
    kategori: "Atasan",
    warnaHex: "#FFFFFF",
    warnaNama: "Putih",
    motif: "Polos",
    formalitas: 4,
    cuaca: ["Cerah", "Mendung", "Hujan", "Ruangan Ber-AC"],
    createdAt: "2026-01-01T08:00:00.000Z",
  },
  {
    id: "item-2",
    nama: "Kaos Oversized Hitam",
    kategori: "Atasan",
    warnaHex: "#1E293B",
    warnaNama: "Hitam",
    motif: "Polos",
    formalitas: 1,
    cuaca: ["Cerah", "Mendung"],
    createdAt: "2026-01-02T08:00:00.000Z",
  },
  {
    id: "item-3",
    nama: "Jaket Bomber Navy",
    kategori: "Outer",
    warnaHex: "#1E3A8A",
    warnaNama: "Navy",
    motif: "Polos",
    formalitas: 2,
    cuaca: ["Mendung", "Hujan", "Ruangan Ber-AC"],
    createdAt: "2026-01-03T08:00:00.000Z",
  },
  {
    id: "item-4",
    nama: "Blazer Kasual Abu-Abu",
    kategori: "Outer",
    warnaHex: "#64748B",
    warnaNama: "Abu-Abu",
    motif: "Polos",
    formalitas: 5,
    cuaca: ["Cerah", "Mendung", "Hujan", "Ruangan Ber-AC"],
    createdAt: "2026-01-04T08:00:00.000Z",
  },
  {
    id: "item-5",
    nama: "Celana Chino Cream",
    kategori: "Bawahan",
    warnaHex: "#E7D8C9",
    warnaNama: "Cream",
    motif: "Polos",
    formalitas: 3,
    cuaca: ["Cerah", "Mendung", "Hujan", "Ruangan Ber-AC"],
    createdAt: "2026-01-05T08:00:00.000Z",
  },
  {
    id: "item-6",
    nama: "Celana Jeans Dark Blue",
    kategori: "Bawahan",
    warnaHex: "#1D4ED8",
    warnaNama: "Dark Blue",
    motif: "Polos",
    formalitas: 2,
    cuaca: ["Cerah", "Mendung", "Hujan", "Ruangan Ber-AC"],
    createdAt: "2026-01-06T08:00:00.000Z",
  },
  {
    id: "item-7",
    nama: "Celana Bahan Hitam",
    kategori: "Bawahan",
    warnaHex: "#0F172A",
    warnaNama: "Hitam Pekat",
    motif: "Polos",
    formalitas: 5,
    cuaca: ["Cerah", "Mendung", "Hujan", "Ruangan Ber-AC"],
    createdAt: "2026-01-07T08:00:00.000Z",
  },
  {
    id: "item-8",
    nama: "Sneakers Putih Klasik",
    kategori: "Alas Kaki",
    warnaHex: "#F8FAFC",
    warnaNama: "Putih Klasik",
    motif: "Polos",
    formalitas: 2,
    cuaca: ["Cerah", "Mendung", "Hujan", "Ruangan Ber-AC"],
    createdAt: "2026-01-08T08:00:00.000Z",
  },
  {
    id: "item-9",
    nama: "Hoodie Fleece Charcoal",
    kategori: "Outer",
    warnaHex: "#334155",
    warnaNama: "Charcoal",
    motif: "Polos",
    formalitas: 1,
    cuaca: ["Hujan", "Ruangan Ber-AC"],
    createdAt: "2026-01-09T08:00:00.000Z",
  },
  {
    id: "item-10",
    nama: "Kacamata Hitam UV",
    kategori: "Aksesoris",
    warnaHex: "#0F172A",
    warnaNama: "Hitam UV",
    motif: "Polos",
    formalitas: 2,
    cuaca: ["Cerah"],
    createdAt: "2026-01-10T08:00:00.000Z",
  },
];

const NEW_V2_DEFAULT_ITEMS = INITIAL_WARDROBE_ITEMS.slice(8);

const STORAGE_KEY = "wearwise_wardrobe_v1";
const MIGRATION_V2_KEY = "wearwise_wardrobe_migrated_v2";
const WEATHER_STORAGE_KEY = "wearwise_weather_v1";
const SYNC_EVENT = "wearwise-local-sync";

// External store snapshot cache for SSR-safe localStorage sync
let cachedRawWardrobe: string | null = null;
let cachedWardrobeItems: GarmentItem[] = INITIAL_WARDROBE_ITEMS;
let cachedWeatherId: WeatherCondition = "Cerah";

function subscribeStore(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("storage", callback);
  window.addEventListener(SYNC_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(SYNC_EVENT, callback);
  };
}

function emitStoreChange() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(SYNC_EVENT));
  }
}

function getWardrobeSnapshot(): GarmentItem[] {
  if (typeof window === "undefined") return INITIAL_WARDROBE_ITEMS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === null) {
      const initialJson = JSON.stringify(INITIAL_WARDROBE_ITEMS);
      window.localStorage.setItem(STORAGE_KEY, initialJson);
      window.localStorage.setItem(MIGRATION_V2_KEY, "true");
      cachedRawWardrobe = initialJson;
      cachedWardrobeItems = INITIAL_WARDROBE_ITEMS;
      return cachedWardrobeItems;
    }

    const migratedV2 = window.localStorage.getItem(MIGRATION_V2_KEY) === "true";
    if (!migratedV2) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const existingIds = new Set(parsed.map((item: GarmentItem) => item.id));
        const existingNames = new Set(
          parsed.map((item: GarmentItem) => item.nama?.toLowerCase())
        );
        const missingDefaults = NEW_V2_DEFAULT_ITEMS.filter(
          (def) =>
            !existingIds.has(def.id) &&
            !existingNames.has(def.nama.toLowerCase())
        );
        const merged =
          missingDefaults.length > 0
            ? [...parsed, ...missingDefaults]
            : parsed;
        const mergedJson = JSON.stringify(merged);
        window.localStorage.setItem(STORAGE_KEY, mergedJson);
        window.localStorage.setItem(MIGRATION_V2_KEY, "true");
        cachedRawWardrobe = mergedJson;
        cachedWardrobeItems = merged;
        return cachedWardrobeItems;
      }
    }

    if (raw !== cachedRawWardrobe) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        cachedRawWardrobe = raw;
        cachedWardrobeItems = parsed;
      }
    }
  } catch {
    // Fallback to in-memory cache
  }
  return cachedWardrobeItems;
}

function getServerWardrobeSnapshot(): GarmentItem[] {
  return INITIAL_WARDROBE_ITEMS;
}

function writeWardrobeItems(nextItems: GarmentItem[]) {
  cachedWardrobeItems = nextItems;
  try {
    const serialized = JSON.stringify(nextItems);
    cachedRawWardrobe = serialized;
    window.localStorage.setItem(STORAGE_KEY, serialized);
    window.localStorage.setItem(MIGRATION_V2_KEY, "true");
  } catch {
    // Keep in-memory cache updated if storage quota is full
  }
  emitStoreChange();
}

function getWeatherSnapshot(): WeatherCondition {
  if (typeof window === "undefined") return "Cerah";
  try {
    const saved = window.localStorage.getItem(
      WEATHER_STORAGE_KEY
    ) as WeatherCondition | null;
    if (saved && WEATHER_OPTIONS.some((w) => w.id === saved)) {
      cachedWeatherId = saved;
    }
  } catch {
    // Ignore
  }
  return cachedWeatherId;
}

function getServerWeatherSnapshot(): WeatherCondition {
  return "Cerah";
}

function getHydratedSnapshot(): boolean {
  return true;
}

function getServerHydratedSnapshot(): boolean {
  return false;
}

interface WardrobeContextValue {
  items: GarmentItem[];
  isHydrated: boolean;
  cuacaAktif: WeatherCondition;
  currentWeather: WeatherSimulation;
  setCurrentWeatherById: (id: WeatherCondition) => void;
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  addItem: (item: Omit<GarmentItem, "id" | "createdAt">) => GarmentItem;
  updateItem: (
    id: string,
    updates: Partial<Omit<GarmentItem, "id" | "createdAt">>
  ) => void;
  deleteItem: (id: string) => void;
  resetWardrobe: () => void;
  selectedOutfit: SelectedOutfit | null;
  setSelectedOutfit: (outfit: SelectedOutfit | null) => void;
  missingRequirement: MissingRequirement | null;
  setMissingRequirement: (requirement: MissingRequirement | null) => void;
}

const WardrobeContext = createContext<WardrobeContextValue | undefined>(
  undefined
);

export function WardrobeProvider({ children }: { children: React.ReactNode }) {
  const items = useSyncExternalStore(
    subscribeStore,
    getWardrobeSnapshot,
    getServerWardrobeSnapshot
  );
  const currentWeatherId = useSyncExternalStore(
    subscribeStore,
    getWeatherSnapshot,
    getServerWeatherSnapshot
  );
  const isHydrated = useSyncExternalStore(
    subscribeStore,
    getHydratedSnapshot,
    getServerHydratedSnapshot
  );

  const [activeTab, setActiveTab] = useState<ActiveTab>("lemari");
  const [selectedOutfit, setSelectedOutfit] = useState<SelectedOutfit | null>(
    null
  );
  const [missingRequirement, setMissingRequirement] =
    useState<MissingRequirement | null>(null);

  const setCurrentWeatherById = useCallback((id: WeatherCondition) => {
    cachedWeatherId = id;
    try {
      window.localStorage.setItem(WEATHER_STORAGE_KEY, id);
    } catch {
      // Ignore
    }
    emitStoreChange();
  }, []);

  const addItem = useCallback(
    (newItemData: Omit<GarmentItem, "id" | "createdAt">) => {
      const newItem: GarmentItem = {
        ...newItemData,
        id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        createdAt: new Date().toISOString(),
      };
      const current = getWardrobeSnapshot();
      writeWardrobeItems([newItem, ...current]);
      return newItem;
    },
    []
  );

  const updateItem = useCallback(
    (id: string, updates: Partial<Omit<GarmentItem, "id" | "createdAt">>) => {
      const current = getWardrobeSnapshot();
      writeWardrobeItems(
        current.map((item) => (item.id === id ? { ...item, ...updates } : item))
      );
    },
    []
  );

  const deleteItem = useCallback((id: string) => {
    const current = getWardrobeSnapshot();
    writeWardrobeItems(current.filter((item) => item.id !== id));
  }, []);

  const resetWardrobe = useCallback(() => {
    writeWardrobeItems(INITIAL_WARDROBE_ITEMS);
  }, []);

  const currentWeather =
    WEATHER_OPTIONS.find((w) => w.id === currentWeatherId) ||
    WEATHER_OPTIONS[0];

  return (
    <WardrobeContext.Provider
      value={{
        items,
        isHydrated,
        cuacaAktif: currentWeather.id,
        currentWeather,
        setCurrentWeatherById,
        activeTab,
        setActiveTab,
        addItem,
        updateItem,
        deleteItem,
        resetWardrobe,
        selectedOutfit,
        setSelectedOutfit,
        missingRequirement,
        setMissingRequirement,
      }}
    >
      {children}
    </WardrobeContext.Provider>
  );
}

export function useWardrobe() {
  const ctx = useContext(WardrobeContext);
  if (!ctx) {
    throw new Error("useWardrobe harus digunakan di dalam WardrobeProvider");
  }
  return ctx;
}
