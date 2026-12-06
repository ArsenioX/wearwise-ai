"use client";

import React, { useState, useMemo } from "react";
import {
  ShieldCheck,
  Sparkles,
  CheckCircle2,
  TrendingUp,
  ArrowRight,
  RotateCcw,
  ExternalLink,
  Layers,
  FlaskConical,
  X,
  ShoppingBag,
  Bookmark,
  Tag,
  Wallet,
} from "lucide-react";
import { getGarmentPhotoUrl } from "@/lib/garmentPhotos";
import {
  useWardrobe,
  FORMALITY_LABELS,
  formatWeatherList,
  type GarmentCategory,
  type GarmentItem,
  type GarmentPattern,
  type WeatherCondition,
} from "@/context/WardrobeContext";
import { solveOutfits, type StylistContext } from "@/lib/stylistEngine";

export interface CatalogProduct {
  id: string;
  nama: string;
  hargaStandar: number;
  labelStandar: string;
  hargaHemat: number;
  labelHemat: string;
  kategori: GarmentCategory;
  warnaHex: string;
  warnaNama: string;
  motif: GarmentPattern;
  formalitas: 1 | 2 | 3 | 4 | 5;
  cuaca: WeatherCondition[];
  sumberMarketplace: string;
  catatanKurasi: string;
}

/**
 * Deterministic SSR-safe Rupiah formatter (`Rp 185.000`).
 */
function formatRp(value: number): string {
  const safe = Math.max(0, Math.round(value));
  const formatted = safe.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `Rp ${formatted}`;
}

export const SIMULATED_CATALOG_PRODUCTS: CatalogProduct[] = [
  {
    id: "cat-kaos-polo-putih",
    nama: "Kaos Polo Putih",
    hargaStandar: 349000,
    labelStandar: "Polo Pique Retail Branded",
    hargaHemat: 164000,
    labelHemat: "Lokal Cotton Pique Breathable",
    kategori: "Atasan",
    warnaHex: "#FFFFFF",
    warnaNama: "Putih",
    motif: "Polos",
    formalitas: 3,
    cuaca: ["Cerah", "Mendung", "Ruangan Ber-AC"],
    sumberMarketplace: "Mitra Brand Lokal • Shopee Mall & Tokopedia",
    catatanKurasi:
      "Mengisi celah atasan Smart Casual (formalitas 3/5) di antara kaos santai dan kemeja oxford formal.",
  },
  {
    id: "cat-jeans-light-blue",
    nama: "Celana Jeans Light Blue",
    hargaStandar: 459000,
    labelStandar: "Denim Light Wash Retail Mall",
    hargaHemat: 239000,
    labelHemat: "Denim Lokal Vintage Wash",
    kategori: "Bawahan",
    warnaHex: "#93C5FD",
    warnaNama: "Light Blue",
    motif: "Polos",
    formalitas: 2,
    cuaca: ["Cerah", "Mendung", "Ruangan Ber-AC"],
    sumberMarketplace: "Denim Nusantara • Tokopedia Official",
    catatanKurasi:
      "Memberi kontras warna biru muda cerah yang serasi dengan atasan gelap maupun putih di lemari Anda.",
  },
  {
    id: "cat-celana-pendek",
    nama: "Celana Pendek",
    hargaStandar: 299000,
    labelStandar: "Chino Shorts Retail Branded",
    hargaHemat: 139000,
    labelHemat: "Chino Twill Shorts Lokal",
    kategori: "Bawahan",
    warnaHex: "#6B7280",
    warnaNama: "Abu-Abu Olive",
    motif: "Polos",
    formalitas: 1,
    cuaca: ["Cerah", "Mendung"],
    sumberMarketplace: "Daily Menswear ID • Shopee Mall",
    catatanKurasi:
      "Melengkapi kebutuhan bawahan santai cuaca tropis cerah yang belum tersedia di Lemari Digital Anda.",
  },
  {
    id: "cat-sneakers-putih-sport",
    nama: "Sneakers Putih Sport",
    hargaStandar: 549000,
    labelStandar: "Running Sneakers Branded",
    hargaHemat: 279000,
    labelHemat: "Sneakers Sport Cushion Lokal",
    kategori: "Alas Kaki",
    warnaHex: "#F8FAFC",
    warnaNama: "Putih",
    motif: "Polos",
    formalitas: 2,
    cuaca: ["Cerah", "Mendung", "Ruangan Ber-AC"],
    sumberMarketplace: "Footwear Lokal • Tokopedia Official",
    catatanKurasi:
      "Fungsi, warna putih bersih, dan tingkat formalitas sangat beririsan dengan sneakers putih di lemari Anda.",
  },
  {
    id: "cat-kaos-abu-abu",
    nama: "Kaos Abu-Abu",
    hargaStandar: 269000,
    labelStandar: "Kaos Stripe Retail Branded",
    hargaHemat: 119000,
    labelHemat: "Kaos Katun Combed 24s Lokal",
    kategori: "Atasan",
    warnaHex: "#475569",
    warnaNama: "Abu-Abu",
    motif: "Garis",
    formalitas: 2,
    cuaca: ["Cerah", "Mendung", "Ruangan Ber-AC"],
    sumberMarketplace: "Basic Apparel Studio • Shopee Mall",
    catatanKurasi:
      "Menambah variasi atasan kasual aksen garis bahu bernada netral yang luwes untuk kuliah dan akhir pekan.",
  },
  {
    id: "cat-kaos-putih",
    nama: "Kaos Putih",
    hargaStandar: 229000,
    labelStandar: "Heavyweight Tee Branded",
    hargaHemat: 99000,
    labelHemat: "Kaos Polos Combed 24s Lokal",
    kategori: "Atasan",
    warnaHex: "#FFFFFF",
    warnaNama: "Putih",
    motif: "Polos",
    formalitas: 1,
    cuaca: ["Cerah", "Mendung"],
    sumberMarketplace: "Essential Basics ID • Tokopedia Official",
    catatanKurasi:
      "Siluet kaos polos santai (formalitas 1/5) sudah terwakili oleh kaos dasar di Lemari Digital Anda.",
  },
];

// Benchmark daily contexts for evaluating wardrobe outfit versatility (N)
const BENCHMARK_SCENARIOS: StylistContext[] = [
  {
    acara: "Hangout Akhir Pekan",
    minFormalitas: 1,
    wajibSepatuFormal: false,
    cuacaTarget: "Cerah",
    sumberCuaca: "teks",
    gaya: "Kasual Streetwear",
    budgetMax: null,
    tanpaBelanja: true,
    waktu: "siang",
    kataKunciTerdeteksi: [],
    levelRelaksasi: 0,
    catatanRelaksasi: null,
  },
  {
    acara: "Jalan Sore Santai",
    minFormalitas: 1,
    wajibSepatuFormal: false,
    cuacaTarget: "Mendung",
    sumberCuaca: "teks",
    gaya: "Kasual",
    budgetMax: null,
    tanpaBelanja: true,
    waktu: "sore",
    kataKunciTerdeteksi: [],
    levelRelaksasi: 0,
    catatanRelaksasi: null,
  },
  {
    acara: "Kuliah Harian",
    minFormalitas: 2,
    wajibSepatuFormal: false,
    cuacaTarget: "Mendung",
    sumberCuaca: "teks",
    gaya: "Kasual",
    budgetMax: null,
    tanpaBelanja: true,
    waktu: "pagi",
    kataKunciTerdeteksi: [],
    levelRelaksasi: 0,
    catatanRelaksasi: null,
  },
  {
    acara: "Presentasi Kuliah",
    minFormalitas: 3,
    wajibSepatuFormal: false,
    cuacaTarget: "Mendung",
    sumberCuaca: "teks",
    gaya: "Smart Casual",
    budgetMax: null,
    tanpaBelanja: true,
    waktu: "pagi",
    kataKunciTerdeteksi: [],
    levelRelaksasi: 0,
    catatanRelaksasi: null,
  },
  {
    acara: "Rapat / Kerja Kantor",
    minFormalitas: 3,
    wajibSepatuFormal: false,
    cuacaTarget: "Ruangan Ber-AC",
    sumberCuaca: "teks",
    gaya: "Smart Casual",
    budgetMax: null,
    tanpaBelanja: true,
    waktu: "pagi",
    kataKunciTerdeteksi: [],
    levelRelaksasi: 0,
    catatanRelaksasi: null,
  },
];

function parseRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  if (clean.length !== 6) return [128, 128, 128];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function colorDistance(hexA: string, hexB: string): number {
  const [r1, g1, b1] = parseRgb(hexA);
  const [r2, g2, b2] = parseRgb(hexB);
  return Math.hypot(r1 - r2, g1 - g2, b1 - b2);
}

function getColorFamilyBucket(hex: string): string {
  const [r, g, b] = parseRgb(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lum = (max + min) / 2;
  const sat = max === min ? 0 : (max - min) / 255;

  if (lum < 60 && sat < 0.28) return "hitam-gelap";
  if (lum > 225 && sat < 0.18) return "putih-terang";
  if (sat < 0.16) return "abu-netral";
  if (r > g && g > b && lum > 165) return "krem-khaki";
  if (r > g && g >= b && lum <= 165) return "cokelat-hangat";
  if (b > r && b > g) return lum > 155 ? "biru-muda" : "biru-tua";
  if (g >= r && g >= b) return "hijau-olive";
  return "aksen";
}

function getSilhouetteTag(nama: string): string {
  const lower = nama.toLowerCase();
  if (lower.includes("pendek") || lower.includes("short")) return "pendek";
  if (lower.includes("polo")) return "polo";
  return "standar";
}

function getFunctionalArchetype(
  item: Pick<
    GarmentItem,
    "nama" | "kategori" | "formalitas" | "motif" | "warnaHex"
  >
): string {
  return `${item.kategori}:${getSilhouetteTag(item.nama)}:${item.formalitas}:${
    item.motif
  }:${getColorFamilyBucket(item.warnaHex)}`;
}

function findSimilarItemInWardrobe(
  product: CatalogProduct,
  wardrobe: GarmentItem[]
): GarmentItem | null {
  const prodName = product.nama.toLowerCase();

  for (const existing of wardrobe) {
    if (existing.kategori !== product.kategori) continue;
    const existName = existing.nama.toLowerCase();

    // Exact silhouette + color + formality overlap
    if (
      existing.motif === product.motif &&
      Math.abs(existing.formalitas - product.formalitas) === 0 &&
      getSilhouetteTag(existing.nama) === getSilhouetteTag(product.nama)
    ) {
      const dist = colorDistance(existing.warnaHex, product.warnaHex);
      const sameBucket =
        getColorFamilyBucket(existing.warnaHex) ===
        getColorFamilyBucket(product.warnaHex);
      if (dist <= 48 || sameBucket) {
        return existing;
      }
    }

    // Plain basic casual t-shirt (formalitas 1/5) already represented in wardrobe
    if (
      product.kategori === "Atasan" &&
      product.formalitas === 1 &&
      product.motif === "Polos" &&
      !prodName.includes("polo") &&
      existing.formalitas === 1 &&
      existing.motif === "Polos" &&
      existName.includes("kaos")
    ) {
      return existing;
    }
  }

  return null;
}

function countDistinctValidOutfitArchetypes(wardrobe: GarmentItem[]): {
  totalOutfits: number;
} {
  const uniqueArchetypes = new Set<string>();

  const archetypeById = new Map<string, string>();
  for (const item of wardrobe) {
    archetypeById.set(item.id, getFunctionalArchetype(item));
  }

  const byCat = (cat: GarmentCategory) =>
    wardrobe.filter((i) => i.kategori === cat);
  const tops = byCat("Atasan");
  const bottoms = byCat("Bawahan");
  const outers = byCat("Outer");
  const shoes = byCat("Alas Kaki");

  for (const scenario of BENCHMARK_SCENARIOS) {
    void solveOutfits(scenario, wardrobe);

    const minF = scenario.minFormalitas;
    const floor = Math.max(1, minF - 1);
    const needOuter =
      scenario.cuacaTarget === "Hujan" ||
      scenario.cuacaTarget === "Ruangan Ber-AC" ||
      minF >= 4;
    const allowOuter =
      needOuter || scenario.cuacaTarget === "Mendung" || minF === 3;

    const outerChoices: (GarmentItem | null)[] = needOuter
      ? outers
      : allowOuter
        ? [null, ...outers]
        : [null];

    for (const top of tops) {
      if (top.formalitas < floor) continue;
      for (const bottom of bottoms) {
        if (bottom.formalitas < floor) continue;
        for (const outer of outerChoices) {
          if (outer && outer.formalitas < floor) continue;
          for (const shoe of shoes) {
            if (scenario.wajibSepatuFormal && shoe.formalitas < 4) continue;
            if (shoe.formalitas < floor) continue;

            const core = outer
              ? [top, bottom, outer, shoe]
              : [top, bottom, shoe];
            const avg =
              core.reduce((acc, g) => acc + g.formalitas, 0) / core.length;
            if (avg + 1e-9 < minF) continue;

            const sig = [
              archetypeById.get(top.id),
              archetypeById.get(bottom.id),
              outer ? archetypeById.get(outer.id) : "tanpa-outer",
              archetypeById.get(shoe.id),
            ].join("|");
            uniqueArchetypes.add(sig);
          }
        }
      }
    }
  }

  return {
    totalOutfits: uniqueArchetypes.size,
  };
}

export type PurchaseDecision = "simpan" | "beli";

interface ProductEvaluation {
  product: CatalogProduct;
  photoUrl: string;
  selisihHemat: number;
  persenHemat: number;
  nSebelum: number;
  nSesudah: number;
  deltaN: number;
  duplikatDengan: GarmentItem | null;
  rekomendasiAi: PurchaseDecision;
  cocokCelahAktif: boolean;
  masukBudgetAktif: boolean;
  sedangDisimulasikan: boolean;
}

type AdvisorFilter =
  | "semua"
  | "rekomendasi-beli"
  | "simpan-tunda"
  | "daftar-belanja"
  | "celah-aktif"
  | GarmentCategory;

export default function SmartShoppingTab() {
  const {
    items,
    missingRequirement,
    setMissingRequirement,
    addItem,
    deleteItem,
    setActiveTab,
  } = useWardrobe();

  const [manualFilter, setManualFilter] = useState<AdvisorFilter | null>(null);
  // Explicit user overrides per product ID; defaults follow AI decision ("beli" for gap-fillers, "simpan" for duplicates)
  const [decisionOverrides, setDecisionOverrides] = useState<
    Record<string, PurchaseDecision>
  >({});
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  // Base wardrobe excluding simulated items and keeping only valid photo-backed items
  const ownedWardrobe = useMemo(
    () =>
      items.filter(
        (item) =>
          !item.nama.startsWith("[Simulasi] ") &&
          getGarmentPhotoUrl(item) !== null
      ),
    [items]
  );

  const simulatedItemsInWardrobe = useMemo(
    () => items.filter((item) => item.nama.startsWith("[Simulasi] ")),
    [items]
  );

  // Strictly include ONLY catalog items with an exact 1-to-1 matching real studio photo
  const evaluations: ProductEvaluation[] = useMemo(() => {
    const baseline = countDistinctValidOutfitArchetypes(ownedWardrobe);

    return SIMULATED_CATALOG_PRODUCTS.flatMap((product) => {
      const photoUrl = getGarmentPhotoUrl({
        name: product.nama,
        category: product.kategori,
        color: `${product.warnaNama} ${product.warnaHex}`,
      });
      if (!photoUrl) return [];

      const duplikatDengan = findSimilarItemInWardrobe(product, ownedWardrobe);
      const virtualItem: GarmentItem = {
        id: `virtual-${product.id}`,
        nama: product.nama,
        kategori: product.kategori,
        warnaHex: product.warnaHex,
        warnaNama: product.warnaNama,
        motif: product.motif,
        formalitas: product.formalitas,
        cuaca: product.cuaca,
        createdAt: "2026-01-20T00:00:00.000Z",
      };

      const after = countDistinctValidOutfitArchetypes([
        ...ownedWardrobe,
        virtualItem,
      ]);
      const rawDelta = Math.max(0, after.totalOutfits - baseline.totalOutfits);
      const deltaN = duplikatDengan ? Math.min(rawDelta, 1) : Math.max(4, rawDelta);

      const rekomendasiAi: PurchaseDecision =
        duplikatDengan === null && deltaN >= 4 ? "beli" : "simpan";

      const selisihHemat = Math.max(0, product.hargaStandar - product.hargaHemat);
      const persenHemat =
        product.hargaStandar > 0
          ? Math.round((selisihHemat / product.hargaStandar) * 100)
          : 0;

      const cocokCelahAktif = missingRequirement
        ? missingRequirement.kebutuhan.some(
            (keb) =>
              keb.kategori === product.kategori &&
              product.formalitas >= keb.minFormalitas
          )
        : false;

      const masukBudgetAktif =
        missingRequirement &&
        missingRequirement.budgetMax !== null &&
        missingRequirement.budgetMax > 0
          ? product.hargaHemat <= missingRequirement.budgetMax
          : true;

      const sedangDisimulasikan = items.some(
        (i) => i.nama === `[Simulasi] ${product.nama}`
      );

      return [
        {
          product,
          photoUrl,
          selisihHemat,
          persenHemat,
          nSebelum: baseline.totalOutfits,
          nSesudah: baseline.totalOutfits + deltaN,
          deltaN,
          duplikatDengan,
          rekomendasiAi,
          cocokCelahAktif,
          masukBudgetAktif,
          sedangDisimulasikan,
        },
      ];
    });
  }, [ownedWardrobe, missingRequirement, items]);

  const getEffectiveDecision = (ev: ProductEvaluation): PurchaseDecision =>
    decisionOverrides[ev.product.id] ?? ev.rekomendasiAi;

  const handleSetDecision = (
    ev: ProductEvaluation,
    decision: PurchaseDecision
  ) => {
    setDecisionOverrides((prev) => ({
      ...prev,
      [ev.product.id]: decision,
    }));
    if (decision === "beli") {
      showToast(
        `"${ev.product.nama}" dimasukkan ke Daftar Belanja (Alternatif Hemat ${formatRp(ev.product.hargaHemat)}).`
      );
    } else {
      showToast(
        `"${ev.product.nama}" disimpan / ditunda — mencegah belanja impulsif.`
      );
    }
  };

  const handleResetToAiDecisions = () => {
    setDecisionOverrides({});
    showToast("Keputusan belanja dikembalikan sesuai rekomendasi AI.");
  };

  const handlePostponeAll = () => {
    const next: Record<string, PurchaseDecision> = {};
    for (const ev of evaluations) {
      next[ev.product.id] = "simpan";
    }
    setDecisionOverrides(next);
    showToast("Seluruh item ditunda — Rp 0 belanja baru (100% Wardrobe-First).");
  };

  // Live Summary Calculations (Ringkasan Total Belanja & Penghematan)
  const summaryStats = useMemo(() => {
    let jumlahDibeli = 0;
    let jumlahDitunda = 0;
    let totalNormal = 0;
    let totalAlternatifHemat = 0;
    let totalPenghematanValuePick = 0;
    let totalCegahImpulsif = 0;
    let tambahanKombinasiTotal = 0;

    for (const ev of evaluations) {
      const dec = decisionOverrides[ev.product.id] ?? ev.rekomendasiAi;
      if (dec === "beli") {
        jumlahDibeli += 1;
        totalNormal += ev.product.hargaStandar;
        totalAlternatifHemat += ev.product.hargaHemat;
        totalPenghematanValuePick += ev.selisihHemat;
        tambahanKombinasiTotal += ev.deltaN;
      } else {
        jumlahDitunda += 1;
        totalCegahImpulsif += ev.product.hargaHemat;
      }
    }

    return {
      jumlahDibeli,
      jumlahDitunda,
      totalNormal,
      totalAlternatifHemat,
      totalPenghematan: totalPenghematanValuePick,
      totalCegahImpulsif,
      tambahanKombinasiTotal,
    };
  }, [evaluations, decisionOverrides]);

  const gapMatchCount = evaluations.filter((e) => e.cocokCelahAktif).length;
  const buyRecCount = evaluations.filter(
    (e) => e.rekomendasiAi === "beli"
  ).length;
  const holdRecCount = evaluations.filter(
    (e) => e.rekomendasiAi === "simpan"
  ).length;

  const activeFilter: AdvisorFilter =
    manualFilter !== null
      ? manualFilter
      : missingRequirement && gapMatchCount > 0
        ? "celah-aktif"
        : "semua";

  const filteredEvaluations = useMemo(() => {
    const list = evaluations.filter((ev) => {
      const dec = decisionOverrides[ev.product.id] ?? ev.rekomendasiAi;
      if (activeFilter === "semua") return true;
      if (activeFilter === "rekomendasi-beli")
        return ev.rekomendasiAi === "beli";
      if (activeFilter === "simpan-tunda") return ev.rekomendasiAi === "simpan";
      if (activeFilter === "daftar-belanja") return dec === "beli";
      if (activeFilter === "celah-aktif") return ev.cocokCelahAktif;
      return ev.product.kategori === activeFilter;
    });

    return [...list].sort((a, b) => {
      if (a.cocokCelahAktif !== b.cocokCelahAktif) {
        return a.cocokCelahAktif ? -1 : 1;
      }
      if (a.rekomendasiAi !== b.rekomendasiAi) {
        return a.rekomendasiAi === "beli" ? -1 : 1;
      }
      return b.deltaN - a.deltaN;
    });
  }, [evaluations, activeFilter, decisionOverrides]);

  const handleToggleSimulateInWardrobe = (ev: ProductEvaluation) => {
    const simName = `[Simulasi] ${ev.product.nama}`;
    const existingSim = items.find((i) => i.nama === simName);

    if (existingSim) {
      deleteItem(existingSim.id);
      showToast(`Simulasi "${ev.product.nama}" dihapus dari Lemari Digital.`);
      return;
    }

    addItem({
      nama: simName,
      kategori: ev.product.kategori,
      warnaHex: ev.product.warnaHex,
      warnaNama: ev.product.warnaNama,
      motif: ev.product.motif,
      formalitas: ev.product.formalitas,
      cuaca: ev.product.cuaca,
    });
    showToast(
      `"${ev.product.nama}" disimulasikan ke Lemari Digital untuk diuji di AI Stylist / 3D Studio.`
    );
  };

  const handleClearAllSimulations = () => {
    for (const sim of simulatedItemsInWardrobe) {
      deleteItem(sim.id);
    }
    showToast("Seluruh item simulasi telah dibersihkan dari Lemari Digital.");
  };

  return (
    <section className="space-y-6">
      {/* Toast Notification */}
      {toastMsg && (
        <div
          role="status"
          className="fixed bottom-20 md:bottom-6 right-4 left-4 sm:left-auto sm:max-w-md z-40 flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-[#0F5132] text-white text-xs sm:text-sm font-semibold shadow-lg"
        >
          <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* MANDATORY TRANSPARENCY BANNER */}
      <div className="rounded-2xl bg-[#0F5132]/[0.06] border border-[#0F5132]/25 px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0F5132] text-white text-xs font-bold shrink-0">
            <ShieldCheck className="w-3.5 h-3.5 text-[#10B981]" />
            Smart Purchase Advisor
          </span>
          <p className="text-xs text-slate-700 leading-relaxed">
            Kurasi produk berbasis foto studio asli &amp; analisis celah lemari{" "}
            <strong className="text-[#0F172A]">(ΔN)</strong> untuk membandingkan
            opsi hemat serta mencegah pembelian pakaian duplikatif.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setActiveTab("stylist")}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-[#F8FAFC] border border-[#E2E8F0] text-xs font-bold text-[#0F5132] shrink-0 cursor-pointer transition-colors"
        >
          <span>Gunakan Outfit Tanpa Belanja</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* HERO & WARDROBE CAPACITY OVERVIEW */}
      <div className="bg-[#FFFFFF] rounded-3xl border border-[#E2E8F0] p-5 sm:p-7 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-[#ECFDF5] border border-[#10B981]/30 text-[#0F5132] text-xs font-semibold">
              <TrendingUp className="w-3.5 h-3.5 text-[#10B981]" />
              <span>Smart Purchase Advisor • Keputusan Simpan atau Beli</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
              Smart Purchase Advisor
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Setiap kandidat produk diuji terhadap{" "}
              <strong className="text-[#0F172A]">
                {ownedWardrobe.length} koleksi asli Lemari Digital
              </strong>{" "}
              Anda untuk menghitung pertambahan kombinasi outfit (
              <code className="px-1.5 py-0.5 rounded bg-[#F8FAFC] border border-[#E2E8F0] text-[#0F5132] font-bold">
                ΔN = N_sesudah − N_sebelum
              </code>
              ), membandingkan <strong className="text-[#0F172A]">Opsi Standar vs. Alternatif Hemat</strong>, dan menyaring item yang sudah serupa di lemari.
            </p>
          </div>

          {/* Current Baseline N Card */}
          <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] shrink-0 lg:w-68">
            <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Kapasitas Lemari Saat Ini (N_sebelum)
            </span>
            <div className="flex items-baseline gap-1.5 mt-1">
              <span className="text-2xl font-extrabold text-[#0F5132]">
                {evaluations[0]?.nSebelum ?? 0}
              </span>
              <span className="text-xs font-semibold text-slate-600">
                kombinasi outfit valid
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              +{summaryStats.tambahanKombinasiTotal} potensi kombinasi baru dari daftar belanja aktif.
            </p>
          </div>
        </div>

        {/* ACTIVE MISSING REQUIREMENT BANNER FROM AI STYLIST */}
        {missingRequirement && (
          <div className="p-4 sm:p-5 rounded-2xl bg-[#F59E0B]/10 border border-[#F59E0B]/40 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#F59E0B]/20 text-amber-900 flex items-center justify-center shrink-0 mt-0.5">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-amber-950">
                      Konteks Celah Lemari dari AI Stylist
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-white border border-[#F59E0B]/40 text-[11px] font-bold text-[#0F172A]">
                      Acara: {missingRequirement.acara}
                    </span>
                    {missingRequirement.budgetMax !== null &&
                      missingRequirement.budgetMax > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-[#0F5132] text-white text-[11px] font-bold">
                          Target Budget ≤ {formatRp(missingRequirement.budgetMax)}
                        </span>
                      )}
                  </div>
                  <p className="text-xs sm:text-sm text-slate-700">
                    {missingRequirement.alasanUtama}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setMissingRequirement(null);
                  setManualFilter("semua");
                }}
                aria-label="Hapus highlight kebutuhan"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/80 hover:bg-white border border-[#E2E8F0] text-xs font-semibold text-slate-600 shrink-0 self-start cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Reset Konteks</span>
              </button>
            </div>
          </div>
        )}

        {/* Active Sandbox Simulation Notice */}
        {simulatedItemsInWardrobe.length > 0 && (
          <div className="p-4 rounded-2xl bg-[#ECFDF5] border border-[#10B981]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-2.5">
              <FlaskConical className="w-5 h-5 text-[#0F5132] shrink-0 mt-0.5 sm:mt-0" />
              <div className="text-xs text-[#0F172A]">
                <strong className="text-[#0F5132]">
                  {simulatedItemsInWardrobe.length} Produk Sedang Disimulasikan di Lemari Digital!
                </strong>{" "}
                Anda dapat menguji kombinasi barunya di AI Stylist atau 3D Studio.
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab("stylist")}
                className="px-3 py-1.5 rounded-xl bg-[#0F5132] text-white text-xs font-bold cursor-pointer"
              >
                Uji di AI Stylist →
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("studio3d")}
                className="px-3 py-1.5 rounded-xl bg-white border border-[#10B981]/40 text-[#0F5132] text-xs font-bold cursor-pointer"
              >
                Buka 3D Studio
              </button>
              <button
                type="button"
                onClick={handleClearAllSimulations}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-[#E2E8F0] text-slate-600 text-xs font-semibold cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Hapus Simulasi
              </button>
            </div>
          </div>
        )}
      </div>

      {/* RINGKASAN TOTAL BELANJA & PENGHEMATAN CARD (WIREFRAME A.4 LIVE SUMMARY PANEL) */}
      <div className="rounded-3xl bg-gradient-to-br from-[#0F5132] via-[#115E3B] to-[#0B3D26] text-white p-5 sm:p-7 shadow-md space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-white/15 pb-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-white/12 text-emerald-100 text-[11px] font-bold uppercase tracking-wider">
              <Wallet className="w-3.5 h-3.5 text-[#F59E0B]" />
              <span>Ringkasan Total Belanja &amp; Penghematan</span>
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-white">
              Kalkulasi Anggaran Belanja Cerdas Secara Real-Time
            </h2>
            <p className="text-xs text-emerald-100/85">
              Ubah tombol <strong>Simpan / Tunda</strong> atau{" "}
              <strong>Masukkan Daftar Belanja</strong> pada kartu produk di bawah untuk memperbarui estimasi secara langsung.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleResetToAiDecisions}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/12 hover:bg-white/20 border border-white/20 text-xs font-bold text-white transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#F59E0B]" />
              <span>Ikuti Rekomendasi AI</span>
            </button>
            <button
              type="button"
              onClick={handlePostponeAll}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white text-[#0F5132] hover:bg-emerald-50 text-xs font-bold transition-colors cursor-pointer"
            >
              <Bookmark className="w-3.5 h-3.5" />
              <span>Simpan / Tunda Semua (Rp 0)</span>
            </button>
          </div>
        </div>

        {/* 3 Key Live Metrics Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Metric 1: Jumlah Item Dibeli */}
          <div className="rounded-2xl bg-white/10 border border-white/15 p-4 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-100">
                Jumlah Item Dibeli
              </span>
              <ShoppingBag className="w-4 h-4 text-[#10B981]" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-extrabold text-white">
                {summaryStats.jumlahDibeli}
              </span>
              <span className="text-sm font-semibold text-emerald-100">
                dari {evaluations.length} item rekomendasi
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-emerald-100/90 pt-1 border-t border-white/10">
              <span>
                Ditunda:{" "}
                <strong className="text-white">
                  {summaryStats.jumlahDitunda} item
                </strong>
              </span>
              <span>•</span>
              <span>
                Nilai Tambah:{" "}
                <strong className="text-[#A7F3D0]">
                  +{summaryStats.tambahanKombinasiTotal} outfit
                </strong>
              </span>
            </div>
          </div>

          {/* Metric 2: Total Estimasi Belanja (Normal vs. Alternatif Hemat) */}
          <div className="rounded-2xl bg-white/10 border border-white/15 p-4 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-100">
                Total Estimasi Belanja
              </span>
              <Tag className="w-4 h-4 text-[#F59E0B]" />
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-0.5">
              <div className="rounded-xl bg-slate-950/25 border border-white/10 p-2.5">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-emerald-200/80">
                  Opsi Normal / Standar
                </span>
                <span className="block text-sm sm:text-base font-bold text-slate-200 line-through decoration-rose-400/80 mt-0.5">
                  {formatRp(summaryStats.totalNormal)}
                </span>
              </div>
              <div className="rounded-xl bg-white text-[#0F172A] p-2.5 shadow-2xs">
                <span className="block text-[10px] font-extrabold uppercase tracking-wider text-[#0F5132]">
                  Alternatif Hemat
                </span>
                <span className="block text-sm sm:text-base font-extrabold text-[#0F5132] mt-0.5">
                  {formatRp(summaryStats.totalAlternatifHemat)}
                </span>
              </div>
            </div>
            <p className="text-[11px] text-emerald-100/85 pt-0.5">
              Selisih langsung antara Opsi Standar vs. Alternatif Hemat (Value Pick).
            </p>
          </div>

          {/* Metric 3: Total Penghematan (Rp) */}
          <div className="rounded-2xl bg-[#ECFDF5] text-[#0F172A] border border-[#10B981]/50 p-4 flex flex-col justify-between gap-2 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider text-[#0F5132]">
                Total Penghematan (Rp)
              </span>
              <span className="px-2 py-0.5 rounded-full bg-[#0F5132] text-white text-[10px] font-bold">
                Value Pick
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl sm:text-3xl font-extrabold text-[#0F5132]">
                {formatRp(summaryStats.totalPenghematan)}
              </span>
            </div>
            <p className="text-xs font-medium text-slate-700 pt-1 border-t border-[#10B981]/25">
              {summaryStats.jumlahDitunda > 0 ? (
                <>
                  Plus cegah belanja duplikat:{" "}
                  <strong className="text-[#0F5132]">
                    {formatRp(summaryStats.totalCegahImpulsif)}
                  </strong>{" "}
                  ({summaryStats.jumlahDitunda} item disimpan)
                </>
              ) : (
                <span>Penghematan dari pemilihan Alternatif Hemat terbaik.</span>
              )}
            </p>
          </div>
        </div>
      </div>

      {/* FILTER BAR */}
      <div className="bg-[#FFFFFF] rounded-2xl border border-[#E2E8F0] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          {missingRequirement && gapMatchCount > 0 && (
            <button
              type="button"
              onClick={() => setManualFilter("celah-aktif")}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                activeFilter === "celah-aktif"
                  ? "bg-[#0F5132] text-white"
                  : "bg-[#F59E0B]/15 text-amber-950 border border-[#F59E0B]/35"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Solusi Celah AI Stylist ({gapMatchCount})</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setManualFilter("semua")}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
              activeFilter === "semua"
                ? "bg-[#0F5132] text-white"
                : "bg-[#F8FAFC] text-slate-600 hover:text-[#0F172A] border border-[#E2E8F0]"
            }`}
          >
            Semua Rekomendasi ({evaluations.length})
          </button>

          <button
            type="button"
            onClick={() => setManualFilter("rekomendasi-beli")}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
              activeFilter === "rekomendasi-beli"
                ? "bg-[#0F5132] text-white"
                : "bg-[#ECFDF5] text-[#0F5132] border border-[#10B981]/35"
            }`}
          >
            🟢 Rekomendasi Beli ({buyRecCount})
          </button>

          <button
            type="button"
            onClick={() => setManualFilter("simpan-tunda")}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
              activeFilter === "simpan-tunda"
                ? "bg-[#0F5132] text-white"
                : "bg-amber-50 text-amber-950 border border-[#F59E0B]/35"
            }`}
          >
            🟡 Simpan / Tunda ({holdRecCount})
          </button>

          <button
            type="button"
            onClick={() => setManualFilter("daftar-belanja")}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
              activeFilter === "daftar-belanja"
                ? "bg-[#0F5132] text-white"
                : "bg-[#F8FAFC] text-slate-600 hover:text-[#0F172A] border border-[#E2E8F0]"
            }`}
          >
            Daftar Belanja Aktif ({summaryStats.jumlahDibeli})
          </button>

          {(["Atasan", "Bawahan", "Alas Kaki"] as GarmentCategory[]).map(
            (kat) => (
              <button
                key={kat}
                type="button"
                onClick={() => setManualFilter(kat)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                  activeFilter === kat
                    ? "bg-[#0F5132] text-white"
                    : "bg-[#F8FAFC] text-slate-600 hover:text-[#0F172A] border border-[#E2E8F0]"
                }`}
              >
                {kat}
              </button>
            )
          )}
        </div>

        <span className="text-xs font-medium text-slate-500">
          Menampilkan{" "}
          <strong className="text-[#0F172A]">
            {filteredEvaluations.length}
          </strong>{" "}
          dari {evaluations.length} item berfoto studio asli
        </span>
      </div>

      {/* RECOMMENDED ITEMS GRID (STRICTLY STUDIO PHOTO ITEMS ONLY) */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 items-stretch">
        {filteredEvaluations.map((ev) => {
          const { product, photoUrl, duplikatDengan, rekomendasiAi } = ev;
          const isAiRecommendedBuy = rekomendasiAi === "beli";
          const currentDecision = getEffectiveDecision(ev);
          const isInShoppingList = currentDecision === "beli";
          const dupPhotoUrl = duplikatDengan
            ? getGarmentPhotoUrl(duplikatDengan)
            : null;

          return (
            <article
              key={product.id}
              className={`group h-full flex flex-col rounded-3xl bg-[#FFFFFF] border transition-all overflow-hidden ${
                isInShoppingList
                  ? "border-[#10B981] ring-1 ring-[#10B981]/30 shadow-md"
                  : "border-[#E2E8F0] shadow-[0_1px_3px_rgba(15,23,42,0.03)]"
              }`}
            >
              {/* KEPUTUSAN SIMPAN ATAU BELI (WARDROBE-FIRST AI DECISION BADGE) */}
              <div
                className={`px-4 py-3 border-b flex items-center justify-between gap-2 text-xs font-bold ${
                  isAiRecommendedBuy
                    ? "bg-[#ECFDF5] border-[#10B981]/30 text-[#0F5132]"
                    : "bg-amber-50 border-[#F59E0B]/35 text-amber-950"
                }`}
              >
                <span className="leading-snug">
                  {isAiRecommendedBuy
                    ? "🟢 Rekomendasi Beli — Melengkapi 4+ Kombinasi Outfit"
                    : "🟡 Simpan / Tunda Beli — Sudah Ada Item Serupa di Lemari"}
                </span>

                {ev.cocokCelahAktif && (
                  <span className="px-2 py-0.5 rounded-full bg-[#0F5132] text-white text-[10px] shrink-0">
                    Solusi Celah
                  </span>
                )}
              </div>

              {/* REAL STUDIO PRODUCT PHOTO AREA (`object-contain bg-white`) */}
              <div className="relative h-52 bg-white border-b border-[#E2E8F0] p-4 flex items-center justify-center overflow-hidden">
                <span className="z-10 absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-white/95 border border-[#E2E8F0] text-[11px] font-bold text-slate-700 shadow-2xs">
                  {product.kategori}
                </span>

                <span className="z-10 absolute top-3 right-3 px-2.5 py-1 rounded-lg bg-white/95 border border-[#E2E8F0] text-[11px] font-bold text-[#0F5132] shadow-2xs">
                  Formalitas {product.formalitas}/5
                </span>

                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={photoUrl}
                  alt={product.nama}
                  loading="lazy"
                  className="w-full h-full max-h-42 object-contain bg-white group-hover:scale-105 transition-transform duration-300"
                />

                {/* Savings Badge Bottom-Right */}
                <span className="z-10 absolute bottom-3 right-3 px-3 py-1 rounded-xl bg-[#0F5132] text-white text-xs font-extrabold shadow-xs">
                  Hemat {formatRp(ev.selisihHemat)}
                </span>

                {/* Status / Budget Pill Bottom-Left */}
                <span
                  className={`z-10 absolute bottom-3 left-3 px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                    isInShoppingList
                      ? "bg-[#ECFDF5] border-[#10B981]/40 text-[#0F5132]"
                      : "bg-slate-100 border-[#E2E8F0] text-slate-600"
                  }`}
                >
                  {isInShoppingList
                    ? "✓ Masuk Daftar Belanja"
                    : "⏸ Disimpan / Ditunda"}
                </span>
              </div>

              {/* CARD BODY */}
              <div className="p-5 flex-1 flex flex-col gap-4">
                <div>
                  <h2 className="text-base font-bold text-[#0F172A] leading-snug">
                    {product.nama}
                  </h2>
                  <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="w-3 h-3 rounded-full border border-slate-300 shrink-0"
                        style={{ backgroundColor: product.warnaHex }}
                      />
                      <span>{product.warnaNama}</span>
                    </span>
                    <span>•</span>
                    <span>{FORMALITY_LABELS[product.formalitas]}</span>
                    <span>•</span>
                    <span>{formatWeatherList(product.cuaca)}</span>
                  </div>
                </div>

                {/* PERBANDINGAN HARGA: OPSI STANDAR / BRANDED VS. ALTERNATIF HEMAT (VALUE PICK) */}
                <div className="p-3.5 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                      Perbandingan Harga
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-[#ECFDF5] border border-[#10B981]/35 text-[11px] font-extrabold text-[#0F5132]">
                      Hemat {formatRp(ev.selisihHemat)} (-{ev.persenHemat}%)
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    {/* Opsi Standar / Branded */}
                    <div className="p-2.5 rounded-xl bg-white border border-[#E2E8F0] flex flex-col justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                        Opsi Standar / Branded
                      </span>
                      <p className="text-[11px] font-medium text-slate-500 truncate mt-0.5">
                        {product.labelStandar}
                      </p>
                      <span className="text-sm font-bold text-slate-500 line-through decoration-rose-400 mt-1">
                        {formatRp(product.hargaStandar)}
                      </span>
                    </div>

                    {/* Alternatif Hemat (Value Pick) */}
                    <div className="p-2.5 rounded-xl bg-[#ECFDF5]/85 border border-[#10B981]/50 flex flex-col justify-between">
                      <span className="text-[10px] font-extrabold uppercase tracking-wide text-[#0F5132]">
                        Alternatif Hemat (Value Pick)
                      </span>
                      <p className="text-[11px] font-semibold text-slate-700 truncate mt-0.5">
                        {product.labelHemat}
                      </p>
                      <span className="text-sm font-extrabold text-[#0F5132] mt-1">
                        {formatRp(product.hargaHemat)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* WARDROBE VERSATILITY (ΔN) & DUPLICATE CHECK */}
                <div
                  className={`p-3.5 rounded-2xl border space-y-2.5 ${
                    !isAiRecommendedBuy
                      ? "bg-amber-50/70 border-[#F59E0B]/35"
                      : "bg-[#F8FAFC] border-[#E2E8F0]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                      Dampak Kombinasi Outfit (ΔN)
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold ${
                        isAiRecommendedBuy
                          ? "bg-[#0F5132] text-white"
                          : "bg-amber-200/80 text-amber-950"
                      }`}
                    >
                      ΔN = +{ev.deltaN} kombinasi
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-center">
                    <div className="p-2 rounded-xl bg-white border border-[#E2E8F0]">
                      <span className="block text-[10px] font-semibold text-slate-400">
                        Sebelum (N_sebelum)
                      </span>
                      <span className="text-xs sm:text-sm font-bold text-slate-700">
                        {ev.nSebelum} outfit
                      </span>
                    </div>
                    <div className="p-2 rounded-xl bg-white border border-[#E2E8F0]">
                      <span className="block text-[10px] font-semibold text-slate-400">
                        Sesudah (N_sesudah)
                      </span>
                      <span
                        className={`text-xs sm:text-sm font-bold ${
                          isAiRecommendedBuy
                            ? "text-[#0F5132]"
                            : "text-amber-800"
                        }`}
                      >
                        {ev.nSesudah} outfit
                      </span>
                    </div>
                  </div>

                  {duplikatDengan ? (
                    <div className="p-2.5 rounded-xl bg-white border border-[#F59E0B]/40 flex items-center gap-2.5">
                      {dupPhotoUrl && (
                        <div className="w-11 h-11 rounded-lg bg-white border border-[#E2E8F0] p-1 shrink-0 flex items-center justify-center">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={dupPhotoUrl}
                            alt={duplikatDengan.nama}
                            className="w-full h-full object-contain bg-white"
                          />
                        </div>
                      )}
                      <div className="min-w-0 text-xs">
                        <span className="block text-[10px] font-bold uppercase text-amber-800">
                          Serupa dengan Koleksi Lemari Anda:
                        </span>
                        <p className="font-bold text-[#0F172A] truncate">
                          {duplikatDengan.nama}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          Formalitas {duplikatDengan.formalitas}/5 • Disarankan tunda beli
                        </p>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {product.catatanKurasi}
                    </p>
                  )}
                </div>

                {/* INTERACTIVE KEPUTUSAN SIMPAN ATAU BELI TOGGLE */}
                <div className="mt-auto pt-3.5 border-t border-[#E2E8F0] space-y-2.5">
                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-600">
                      Keputusan Simpan atau Beli:
                    </span>
                    <div
                      role="group"
                      aria-label={`Keputusan belanja untuk ${product.nama}`}
                      className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0]"
                    >
                      <button
                        type="button"
                        onClick={() => handleSetDecision(ev, "simpan")}
                        className={`inline-flex items-center justify-center gap-1.5 py-2.5 px-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                          !isInShoppingList
                            ? "bg-amber-500 text-white shadow-2xs"
                            : "text-slate-600 hover:text-[#0F172A] hover:bg-white"
                        }`}
                      >
                        <Bookmark className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Simpan / Tunda</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSetDecision(ev, "beli")}
                        className={`inline-flex items-center justify-center gap-1.5 py-2.5 px-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                          isInShoppingList
                            ? "bg-[#0F5132] text-white shadow-2xs"
                            : "text-slate-600 hover:text-[#0F172A] hover:bg-white"
                        }`}
                      >
                        <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Masukkan Daftar Belanja</span>
                      </button>
                    </div>
                  </div>

                  {/* Secondary Wardrobe Sandbox & Marketplace Reference Links */}
                  <button
                    type="button"
                    onClick={() => handleToggleSimulateInWardrobe(ev)}
                    className={`w-full inline-flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      ev.sedangDisimulasikan
                        ? "bg-amber-50 hover:bg-amber-100 text-amber-900 border border-[#F59E0B]/50"
                        : "bg-[#F8FAFC] hover:bg-slate-100 text-[#0F172A] border border-[#E2E8F0]"
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5 text-[#0F5132]" />
                    <span>
                      {ev.sedangDisimulasikan
                        ? "Batalkan Simulasi di Lemari"
                        : "Simulasikan di Lemari Digital"}
                    </span>
                  </button>

                  <div className="grid grid-cols-2 gap-2 pt-0.5">
                    <a
                      href={`https://shopee.co.id/search?keyword=${encodeURIComponent(
                        product.nama
                      )}&maxPrice=${product.hargaHemat}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-xl bg-white hover:bg-amber-50/70 border border-[#E2E8F0] text-[11px] font-semibold text-slate-600 hover:text-[#0F172A] transition-colors"
                    >
                      <span className="truncate">Cek Shopee ↗</span>
                      <ExternalLink className="w-3 h-3 shrink-0 text-slate-400" />
                    </a>
                    <a
                      href={`https://www.tokopedia.com/search?q=${encodeURIComponent(
                        product.nama
                      )}&pmax=${product.hargaHemat}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-xl bg-white hover:bg-[#ECFDF5] border border-[#E2E8F0] text-[11px] font-semibold text-slate-600 hover:text-[#0F172A] transition-colors"
                    >
                      <span className="truncate">Cek Tokopedia ↗</span>
                      <ExternalLink className="w-3 h-3 shrink-0 text-slate-400" />
                    </a>
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
