"use client";

import React, { useState, useMemo } from "react";
import {
  ShieldCheck,
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  TrendingUp,
  ArrowRight,
  RotateCcw,
  ExternalLink,
  Info,
  Layers,
  FlaskConical,
  X,
} from "lucide-react";
import GarmentIllustration from "@/components/GarmentIllustration";
import {
  useWardrobe,
  FORMALITY_LABELS,
  formatWeatherList,
  type GarmentCategory,
  type GarmentItem,
  type GarmentPattern,
  type WeatherCondition,
} from "@/context/WardrobeContext";
import {
  formatRupiah,
  solveOutfits,
  type StylistContext,
} from "@/lib/stylistEngine";

export interface CatalogProduct {
  id: string;
  nama: string;
  harga: number;
  kategori: GarmentCategory;
  warnaHex: string;
  warnaNama: string;
  motif: GarmentPattern;
  formalitas: 1 | 2 | 3 | 4 | 5;
  cuaca: WeatherCondition[];
  sumberMarketplace: string;
  tautanSimulasi: string;
  catatanKurasi: string;
}

export const SIMULATED_CATALOG_PRODUCTS: CatalogProduct[] = [
  {
    id: "cat-pantofel-derby",
    nama: "Sepatu Pantofel Derby Kulit Hitam",
    harga: 220000,
    kategori: "Alas Kaki",
    warnaHex: "#0F172A",
    warnaNama: "Hitam Pekat",
    motif: "Polos",
    formalitas: 5,
    cuaca: ["Cerah", "Mendung", "Hujan", "Ruangan Ber-AC"],
    sumberMarketplace: "Katalog Mitra Lokal • Tokopedia Official (Simulasi)",
    tautanSimulasi: "https://wearwise-simulasi.local/produk/pantofel-derby-hitam",
    catatanKurasi:
      "Membuka akses penuh ke seluruh skenario wawancara kerja, sidang, dan acara formal.",
  },
  {
    id: "cat-loafers-suede",
    nama: "Sepatu Loafers Suede Cokelat",
    harga: 185000,
    kategori: "Alas Kaki",
    warnaHex: "#5C4033",
    warnaNama: "Cokelat Espresso",
    motif: "Polos",
    formalitas: 4,
    cuaca: ["Cerah", "Mendung", "Ruangan Ber-AC"],
    sumberMarketplace: "Pengrajin Sepatu Bandung • Shopee Mall (Simulasi)",
    tautanSimulasi: "https://wearwise-simulasi.local/produk/loafers-suede-cokelat",
    catatanKurasi:
      "Alternatif lebih hemat yang luwes untuk smart casual maupun semi-formal kantor.",
  },
  {
    id: "cat-batik-slimfit",
    nama: "Kemeja Batik Slimfit Modern",
    harga: 165000,
    kategori: "Atasan",
    warnaHex: "#1E3A8A",
    warnaNama: "Navy Klasik",
    motif: "Kotak-kotak",
    formalitas: 5,
    cuaca: ["Cerah", "Mendung", "Hujan", "Ruangan Ber-AC"],
    sumberMarketplace: "Wastra Nusantara • Zalora Partner (Simulasi)",
    tautanSimulasi: "https://wearwise-simulasi.local/produk/kemeja-batik-slimfit",
    catatanKurasi:
      "Menambah variasi atasan formal bermotif untuk rapat resmi, seminar, atau kondangan.",
  },
  {
    id: "cat-kaos-hitam",
    nama: "Kaos Polos Hitam Cotton Combed",
    harga: 85000,
    kategori: "Atasan",
    warnaHex: "#1E293B",
    warnaNama: "Hitam Arang",
    motif: "Polos",
    formalitas: 1,
    cuaca: ["Cerah", "Mendung"],
    sumberMarketplace: "Basic Apparel ID • Tokopedia Official (Simulasi)",
    tautanSimulasi: "https://wearwise-simulasi.local/produk/kaos-polos-hitam",
    catatanKurasi:
      "Fungsi, spektrum warna, dan tingkat formalitas identik dengan kaos hitam yang sudah ada di lemari.",
  },
  {
    id: "cat-cardigan-olive",
    nama: "Cardigan Rajut Olive",
    harga: 175000,
    kategori: "Outer",
    warnaHex: "#0F5132",
    warnaNama: "Emerald Tua",
    motif: "Polos",
    formalitas: 3,
    cuaca: ["Mendung", "Hujan", "Ruangan Ber-AC"],
    sumberMarketplace: "Knitwear Studio • Shopee Mall (Simulasi)",
    tautanSimulasi: "https://wearwise-simulasi.local/produk/cardigan-rajut-olive",
    catatanKurasi:
      "Mengisi celah outer smart casual (formalitas 3/5) di antara jaket kasual dan blazer formal.",
  },
  {
    id: "cat-chino-khaki",
    nama: "Celana Chino Khaki",
    harga: 160000,
    kategori: "Bawahan",
    warnaHex: "#DEC9B2",
    warnaNama: "Khaki Muda",
    motif: "Polos",
    formalitas: 3,
    cuaca: ["Cerah", "Mendung", "Hujan", "Ruangan Ber-AC"],
    sumberMarketplace: "Menswear Essentials • Zalora Partner (Simulasi)",
    tautanSimulasi: "https://wearwise-simulasi.local/produk/celana-chino-khaki",
    catatanKurasi:
      "Siluet chino dan palet warna krem/khaki sangat beririsan dengan koleksi bawahan di lemari Anda.",
  },
];

// Benchmark daily contexts for evaluating wardrobe outfit versatility (N)
const BENCHMARK_SCENARIOS: StylistContext[] = [
  {
    acara: "Hangout Santai",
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
    acara: "Kuliah Harian",
    minFormalitas: 2,
    wajibSepatuFormal: false,
    cuacaTarget: "Hujan",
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
  {
    acara: "Wawancara Kerja",
    minFormalitas: 4,
    wajibSepatuFormal: true,
    cuacaTarget: "Ruangan Ber-AC",
    sumberCuaca: "teks",
    gaya: "Formal",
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
  if (sat < 0.14) return "abu-netral";
  if (r > g && g > b && lum > 165) return "krem-khaki";
  if (r > g && g >= b && lum <= 165) return "cokelat-hangat";
  if (b > r && b > g) return "biru-navy";
  if (g >= r && g >= b) return "hijau-olive";
  return "aksen";
}

function getFunctionalArchetype(
  item: Pick<GarmentItem, "kategori" | "formalitas" | "motif" | "warnaHex">
): string {
  return `${item.kategori}:${item.formalitas}:${item.motif}:${getColorFamilyBucket(
    item.warnaHex
  )}`;
}

function findDuplicateInWardrobe(
  product: CatalogProduct,
  wardrobe: GarmentItem[]
): GarmentItem | null {
  for (const existing of wardrobe) {
    if (existing.id === `sim-${product.id}`) continue;
    if (existing.kategori !== product.kategori) continue;
    if (existing.motif !== product.motif) continue;
    if (Math.abs(existing.formalitas - product.formalitas) > 0) continue;

    const dist = colorDistance(existing.warnaHex, product.warnaHex);
    const sameBucket =
      getColorFamilyBucket(existing.warnaHex) ===
      getColorFamilyBucket(product.warnaHex);

    if (dist <= 48 || sameBucket) {
      return existing;
    }
  }
  return null;
}

/**
 * Counts distinct functional outfit archetypes valid across daily benchmark scenarios.
 * Redundant items with identical functional archetype do not inflate look diversity.
 */
function countDistinctValidOutfitArchetypes(wardrobe: GarmentItem[]): {
  totalOutfits: number;
  formalReady: boolean;
} {
  const uniqueArchetypes = new Set<string>();
  let formalReady = false;

  // Map each item ID to its functional archetype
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
    const res = solveOutfits(scenario, wardrobe);
    if (scenario.wajibSepatuFormal && res.totalKombinasiValid > 0) {
      formalReady = true;
    }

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
    formalReady,
  };
}

interface ProductEvaluation {
  product: CatalogProduct;
  nSebelum: number;
  nSesudah: number;
  deltaN: number;
  membukaSkenarioFormal: boolean;
  duplikatDengan: GarmentItem | null;
  statusAdvisor: "pertimbangkan" | "tunda-duplikat" | "opsional";
  cocokCelahAktif: boolean;
  masukBudgetAktif: boolean;
  sedangDisimulasikan: boolean;
}

type ShoppingFilter = "semua" | "celah-aktif" | "nilai-tinggi" | GarmentCategory;

export default function SmartShoppingTab() {
  const {
    items,
    missingRequirement,
    setMissingRequirement,
    addItem,
    deleteItem,
    setActiveTab,
  } = useWardrobe();

  const [manualFilter, setManualFilter] = useState<ShoppingFilter | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const activeFilter: ShoppingFilter =
    manualFilter !== null
      ? manualFilter
      : missingRequirement
      ? "celah-aktif"
      : "semua";

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3500);
  };

  // Base wardrobe excluding any active simulated items so N_sebelum reflects real owned items
  const ownedWardrobe = useMemo(
    () => items.filter((item) => !item.nama.startsWith("[Simulasi] ")),
    [items]
  );

  const simulatedItemsInWardrobe = useMemo(
    () => items.filter((item) => item.nama.startsWith("[Simulasi] ")),
    [items]
  );

  const evaluations: ProductEvaluation[] = useMemo(() => {
    const baseline = countDistinctValidOutfitArchetypes(ownedWardrobe);

    return SIMULATED_CATALOG_PRODUCTS.map((product) => {
      const duplikatDengan = findDuplicateInWardrobe(product, ownedWardrobe);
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
      const deltaN = Math.max(0, after.totalOutfits - baseline.totalOutfits);
      const membukaSkenarioFormal = !baseline.formalReady && after.formalReady;

      let statusAdvisor: "pertimbangkan" | "tunda-duplikat" | "opsional" =
        "opsional";
      if (duplikatDengan !== null) {
        statusAdvisor = "tunda-duplikat";
      } else if (deltaN >= 3) {
        statusAdvisor = "pertimbangkan";
      }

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
          ? product.harga <= missingRequirement.budgetMax
          : true;

      const sedangDisimulasikan = items.some(
        (i) => i.nama === `[Simulasi] ${product.nama}`
      );

      return {
        product,
        nSebelum: baseline.totalOutfits,
        nSesudah: after.totalOutfits,
        deltaN,
        membukaSkenarioFormal,
        duplikatDengan,
        statusAdvisor,
        cocokCelahAktif,
        masukBudgetAktif,
        sedangDisimulasikan,
      };
    });
  }, [ownedWardrobe, missingRequirement, items]);

  const filteredEvaluations = useMemo(() => {
    const list = evaluations.filter((ev) => {
      if (activeFilter === "semua") return true;
      if (activeFilter === "celah-aktif") return ev.cocokCelahAktif;
      if (activeFilter === "nilai-tinggi")
        return ev.statusAdvisor === "pertimbangkan";
      return ev.product.kategori === activeFilter;
    });

    // Sort: gap matches first, then highest deltaN, duplicates at bottom
    return [...list].sort((a, b) => {
      if (a.cocokCelahAktif !== b.cocokCelahAktif) {
        return a.cocokCelahAktif ? -1 : 1;
      }
      if (a.statusAdvisor !== b.statusAdvisor) {
        if (a.statusAdvisor === "tunda-duplikat") return 1;
        if (b.statusAdvisor === "tunda-duplikat") return -1;
      }
      return b.deltaN - a.deltaN;
    });
  }, [evaluations, activeFilter]);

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
      `"${ev.product.nama}" ditambahkan sementara ke lemari untuk diuji di AI Stylist / 3D Studio.`
    );
  };

  const handleClearAllSimulations = () => {
    for (const sim of simulatedItemsInWardrobe) {
      deleteItem(sim.id);
    }
    showToast("Seluruh item simulasi telah dibersihkan dari Lemari Digital.");
  };

  const handleUseWardrobeWithoutShopping = () => {
    setActiveTab("stylist");
  };

  const gapMatchCount = evaluations.filter((e) => e.cocokCelahAktif).length;
  const highValueCount = evaluations.filter(
    (e) => e.statusAdvisor === "pertimbangkan"
  ).length;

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

      {/* MANDATORY TRANSPARENCY BANNER: KATALOG SIMULASI BERIZIN */}
      <div className="rounded-2xl bg-[#0F5132]/[0.06] border border-[#0F5132]/25 px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0F5132] text-white text-xs font-bold shrink-0">
            <ShieldCheck className="w-3.5 h-3.5 text-[#10B981]" />
            Katalog Simulasi Berizin
          </span>
          <p className="text-xs text-slate-700 leading-relaxed">
            Seluruh produk di halaman ini merupakan data kurasi simulasi untuk mendemonstrasikan{" "}
            <strong className="text-[#0F172A]">Smart Purchase Advisor (ΔN)</strong>{" "}
            tanpa transaksi atau tombol checkout impulsif.
          </p>
        </div>

        <button
          type="button"
          onClick={handleUseWardrobeWithoutShopping}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-[#F8FAFC] border border-[#E2E8F0] text-xs font-bold text-[#0F5132] shrink-0 cursor-pointer transition-colors"
        >
          <span>Gunakan Outfit Tanpa Belanja</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* HERO & ACTIVE WARDROBE METRIC OVERVIEW */}
      <div className="bg-[#FFFFFF] rounded-3xl border border-[#E2E8F0] p-5 sm:p-7 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-[#ECFDF5] border border-[#10B981]/30 text-[#0F5132] text-xs font-semibold">
              <TrendingUp className="w-3.5 h-3.5 text-[#10B981]" />
              <span>Smart Purchase Advisor • Analisis Nilai Tambah Outfit (ΔN)</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
              Belanja Cerdas Berbasis Celah Lemari
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Setiap kandidat produk diuji terhadap{" "}
              <strong className="text-[#0F172A]">
                {ownedWardrobe.length} koleksi asli lemari Anda
              </strong>{" "}
              untuk menghitung pertambahan kombinasi outfit valid (
              <code className="px-1.5 py-0.5 rounded bg-[#F8FAFC] border border-[#E2E8F0] text-[#0F5132] font-bold">
                ΔN = N_sesudah − N_sebelum
              </code>
              ) serta mencegah pembelian barang yang duplikatif.
            </p>
          </div>

          {/* Current Baseline N Card */}
          <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] shrink-0 lg:w-64">
            <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Kapasitas Lemari Saat Ini (N_sebelum)
            </span>
            <div className="flex items-baseline gap-1.5 mt-1">
              <span className="text-2xl font-extrabold text-[#0F5132]">
                {evaluations[0]?.nSebelum ?? 0}
              </span>
              <span className="text-xs font-semibold text-slate-600">
                kombinasi gaya valid
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              Dihitung lintas 5 skenario aktivitas & cuaca harian.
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
                      Celah Lemari Terdeteksi dari AI Stylist
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-white border border-[#F59E0B]/40 text-[11px] font-bold text-[#0F172A]">
                      Acara: {missingRequirement.acara}
                    </span>
                    {missingRequirement.budgetMax !== null &&
                      missingRequirement.budgetMax > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-[#0F5132] text-white text-[11px] font-bold">
                          Target Budget ≤{" "}
                          {formatRupiah(missingRequirement.budgetMax)}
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

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {missingRequirement.kebutuhan.map((keb, idx) => (
                <span
                  key={`${keb.kategori}-${idx}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white border border-[#E2E8F0] text-xs font-semibold text-[#0F172A]"
                >
                  <span className="w-2 h-2 rounded-full bg-[#10B981]" />
                  Dicari: {keb.namaKebutuhan} ({keb.kategori}, Formalitas ≥{" "}
                  {keb.minFormalitas}/5)
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Active Sandbox Simulation Notice if user simulated items */}
        {simulatedItemsInWardrobe.length > 0 && (
          <div className="p-4 rounded-2xl bg-[#ECFDF5] border border-[#10B981]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-2.5">
              <FlaskConical className="w-5 h-5 text-[#0F5132] shrink-0 mt-0.5 sm:mt-0" />
              <div className="text-xs text-[#0F172A]">
                <strong className="text-[#0F5132]">
                  {simulatedItemsInWardrobe.length} Produk Sedang Disimulasikan di Lemari Digital!
                </strong>{" "}
                Anda kini dapat menguji ulang skenario di AI Stylist atau melihatnya pada manekin 3D Studio.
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

      {/* FILTER BAR */}
      <div className="bg-[#FFFFFF] rounded-2xl border border-[#E2E8F0] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          {missingRequirement && (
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
            Semua Katalog ({SIMULATED_CATALOG_PRODUCTS.length})
          </button>

          <button
            type="button"
            onClick={() => setManualFilter("nilai-tinggi")}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
              activeFilter === "nilai-tinggi"
                ? "bg-[#0F5132] text-white"
                : "bg-[#F8FAFC] text-slate-600 hover:text-[#0F172A] border border-[#E2E8F0]"
            }`}
          >
            Nilai Tambah Tinggi ({highValueCount})
          </button>

          {(["Alas Kaki", "Atasan", "Outer", "Bawahan"] as GarmentCategory[]).map(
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
          dari {SIMULATED_CATALOG_PRODUCTS.length} produk simulasi
        </span>
      </div>

      {/* CATALOG PRODUCT CARDS GRID */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 items-stretch">
        {filteredEvaluations.map((ev) => {
          const { product, duplikatDengan, statusAdvisor } = ev;
          const isHighValue = statusAdvisor === "pertimbangkan";
          const isDuplicate = statusAdvisor === "tunda-duplikat";

          return (
            <article
              key={product.id}
              className={`h-full flex flex-col rounded-3xl bg-[#FFFFFF] border transition-all overflow-hidden ${
                ev.cocokCelahAktif
                  ? "border-[#10B981] ring-1 ring-[#10B981]/30 shadow-md"
                  : isDuplicate
                  ? "border-[#F59E0B]/50 shadow-[0_1px_3px_rgba(15,23,42,0.03)]"
                  : "border-[#E2E8F0] shadow-[0_1px_3px_rgba(15,23,42,0.03)]"
              }`}
            >
              {/* Top Advisor Recommendation Banner */}
              <div
                className={`px-4 py-2.5 border-b flex items-center justify-between gap-2 text-xs font-bold ${
                  isHighValue
                    ? "bg-[#ECFDF5] border-[#10B981]/30 text-[#0F5132]"
                    : isDuplicate
                    ? "bg-[#F59E0B]/15 border-[#F59E0B]/35 text-amber-950"
                    : "bg-[#F8FAFC] border-[#E2E8F0] text-slate-700"
                }`}
              >
                {isHighValue ? (
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
                    <span className="truncate">
                      Pertimbangkan (Nilai Tambah Tinggi)
                    </span>
                  </span>
                ) : isDuplicate ? (
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0" />
                    <span className="truncate">
                      Tunda Beli (Duplikatif dengan Koleksi Lemari)
                    </span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <Info className="w-4 h-4 text-slate-400 shrink-0" />
                    <span className="truncate">Pelengkap Opsional</span>
                  </span>
                )}

                {ev.cocokCelahAktif && (
                  <span className="px-2 py-0.5 rounded-full bg-[#0F5132] text-white text-[10px] shrink-0">
                    Solusi Celah
                  </span>
                )}
              </div>

              {/* Garment SVG Illustration Studio Area */}
              <div className="relative h-48 bg-[#F8FAFC] border-b border-[#E2E8F0] p-4 flex items-center justify-center">
                <span className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-white/90 border border-[#E2E8F0] text-[11px] font-bold text-slate-700">
                  {product.kategori}
                </span>

                <span className="absolute top-3 right-3 px-2.5 py-1 rounded-lg bg-white/90 border border-[#E2E8F0] text-[11px] font-bold text-[#0F5132]">
                  Formalitas {product.formalitas}/5
                </span>

                <div className="w-32 h-32 flex items-center justify-center">
                  <GarmentIllustration
                    kategori={product.kategori}
                    warnaHex={product.warnaHex}
                    motif={product.motif}
                    nama={product.nama}
                  />
                </div>

                {/* Price Pill Bottom-Right */}
                <span className="absolute bottom-3 right-3 px-3 py-1 rounded-xl bg-[#0F172A] text-white text-xs font-extrabold shadow-xs">
                  {formatRupiah(product.harga)}
                </span>

                {/* Budget check pill if active */}
                {missingRequirement &&
                  missingRequirement.budgetMax !== null &&
                  missingRequirement.budgetMax > 0 && (
                    <span
                      className={`absolute bottom-3 left-3 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                        ev.masukBudgetAktif
                          ? "bg-[#ECFDF5] border-[#10B981]/35 text-[#0F5132]"
                          : "bg-amber-50 border-[#F59E0B]/35 text-amber-900"
                      }`}
                    >
                      {ev.masukBudgetAktif ? "Sesuai Budget" : "Melewati Budget"}
                    </span>
                  )}
              </div>

              {/* Card Details & ΔN Calculator Box */}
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

                {/* SMART PURCHASE ADVISOR (ΔN) BEFORE VS AFTER BOX */}
                <div
                  className={`p-3.5 rounded-2xl border space-y-2.5 ${
                    isDuplicate
                      ? "bg-[#F59E0B]/[0.07] border-[#F59E0B]/35"
                      : "bg-[#F8FAFC] border-[#E2E8F0]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                      Kalkulator Kombinasi (ΔN)
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold ${
                        ev.deltaN >= 3 && !isDuplicate
                          ? "bg-[#0F5132] text-white"
                          : "bg-amber-200/80 text-amber-950"
                      }`}
                    >
                      ΔN = +{ev.deltaN} kombinasi baru
                    </span>
                  </div>

                  {/* Before vs After Comparison Metrics */}
                  <div className="grid grid-cols-2 gap-2 text-center">
                    <div className="p-2 rounded-xl bg-white border border-[#E2E8F0]">
                      <span className="block text-[10px] font-semibold text-slate-400">
                        Sebelum (N_sebelum)
                      </span>
                      <span className="text-sm font-bold text-slate-700">
                        {ev.nSebelum} outfit
                      </span>
                    </div>
                    <div className="p-2 rounded-xl bg-white border border-[#E2E8F0]">
                      <span className="block text-[10px] font-semibold text-slate-400">
                        Sesudah (N_sesudah)
                      </span>
                      <span
                        className={`text-sm font-bold ${
                          ev.deltaN > 0 ? "text-[#0F5132]" : "text-amber-800"
                        }`}
                      >
                        {ev.nSesudah} outfit
                      </span>
                    </div>
                  </div>

                  {/* Duplicate Item Side-by-Side Comparison Warning */}
                  {duplikatDengan ? (
                    <div className="p-2.5 rounded-xl bg-white border border-[#F59E0B]/40 flex items-center gap-2.5">
                      <div className="w-10 h-10 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] p-1 shrink-0">
                        <GarmentIllustration
                          kategori={duplikatDengan.kategori}
                          warnaHex={duplikatDengan.warnaHex}
                          motif={duplikatDengan.motif}
                          nama={duplikatDengan.nama}
                        />
                      </div>
                      <div className="min-w-0 text-xs">
                        <span className="block text-[10px] font-bold uppercase text-amber-800">
                          Sudah Ada di Lemari Anda:
                        </span>
                        <p className="font-bold text-[#0F172A] truncate">
                          {duplikatDengan.nama}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          Formalitas {duplikatDengan.formalitas}/5 • Tidak menambah variasi gaya baru
                        </p>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {product.catatanKurasi}
                      {ev.membukaSkenarioFormal && (
                        <strong className="text-[#0F5132]">
                          {" "}
                          Membuka skenario Wawancara Formal dari 0 solusi!
                        </strong>
                      )}
                    </p>
                  )}
                </div>

                {/* Marketplace Source & Real External Search Deep-Links */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="truncate">{product.sumberMarketplace}</span>
                    <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <a
                      href={`https://shopee.co.id/search?keyword=${encodeURIComponent(
                        product.nama
                      )}&maxPrice=${product.harga}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1 py-2 px-2.5 rounded-xl bg-[#F8FAFC] hover:bg-amber-50/70 border border-[#E2E8F0] hover:border-[#F59E0B]/50 text-xs font-semibold text-[#0F172A] transition-colors"
                    >
                      <span className="truncate">Cari di Shopee ↗</span>
                    </a>
                    <a
                      href={`https://www.tokopedia.com/search?q=${encodeURIComponent(
                        product.nama
                      )}&pmax=${product.harga}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1 py-2 px-2.5 rounded-xl bg-[#F8FAFC] hover:bg-[#ECFDF5] border border-[#E2E8F0] hover:border-[#10B981]/50 text-xs font-semibold text-[#0F172A] transition-colors"
                    >
                      <span className="truncate">Cari di Tokopedia ↗</span>
                    </a>
                  </div>
                </div>

                {/* WARDROBE-FIRST ACTIONS (NO CHECKOUT / IMPULSIVE BUY BUTTONS) */}
                <div className="mt-auto pt-3.5 border-t border-[#E2E8F0] space-y-2">
                  <button
                    type="button"
                    onClick={() => handleToggleSimulateInWardrobe(ev)}
                    className={`w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                      ev.sedangDisimulasikan
                        ? "bg-amber-50 hover:bg-amber-100 text-amber-900 border border-[#F59E0B]/50"
                        : "bg-[#F8FAFC] hover:bg-slate-100 text-[#0F172A] border border-[#E2E8F0]"
                    }`}
                  >
                    <Layers className="w-4 h-4 text-[#0F5132]" />
                    <span>
                      {ev.sedangDisimulasikan
                        ? "Batalkan Simulasi di Lemari"
                        : "Simulasikan di Lemari"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleUseWardrobeWithoutShopping}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#0F5132] hover:bg-[#0c4128] text-white text-xs sm:text-sm font-bold shadow-2xs transition-colors cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4 text-[#10B981]" />
                    <span>Gunakan Outfit Tanpa Belanja</span>
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
