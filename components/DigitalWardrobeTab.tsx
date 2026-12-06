"use client";

import React, { useState, useMemo } from "react";
import {
  Plus,
  Search,
  X,
  SlidersHorizontal,
  Trash2,
  CheckCircle2,
  Shirt,
  Layers,
  Footprints,
  Glasses,
  Sparkles,
  RotateCcw,
} from "lucide-react";
import GarmentModal from "@/components/GarmentModal";
import { WeatherIcon } from "@/components/AppHeader";
import {
  useWardrobe,
  FORMALITY_LABELS,
  formatWeatherList,
  getColorNameFromHex,
  isItemWeatherCompatible,
  type GarmentCategory,
  type GarmentItem,
} from "@/context/WardrobeContext";

type FilterCategory = "Semua" | GarmentCategory;

type GarmentItemWithOptionalImage = GarmentItem & {
  imageUrl?: string;
};

const FALLBACK_STUDIO_PHOTO = "/garments/garment-1%20(1).jpg";

export function resolveWardrobeItemPhoto(
  item: GarmentItemWithOptionalImage
): string {
  const uploadedUrl =
    (item.fotoUrl && item.gunakanFotoAsli !== false
      ? item.fotoUrl.trim()
      : "") ||
    (typeof item.imageUrl === "string" ? item.imageUrl.trim() : "");

  if (uploadedUrl) {
    return uploadedUrl;
  }

  const nama = (item.nama || "").trim().toLowerCase();
  const kategori = (item.kategori || "").trim().toLowerCase();
  const warna = `${item.warnaNama || ""} ${item.warnaHex || ""}`.toLowerCase();

  // Exact / named mappings for the 16 wardrobe items
  if (nama.includes("kemeja oxford putih") || nama.includes("oxford")) {
    return "/garments/garment-1%20(4).jpg";
  }

  if (
    nama.includes("kaos oversized hitam") ||
    (nama.includes("kaos") &&
      (nama.includes("oversized") ||
        nama.includes("hitam") ||
        warna.includes("hitam")))
  ) {
    return "/garments/garment-1%20(10).jpg";
  }

  if (
    nama.includes("jaket bomber") ||
    nama.includes("hoodie fleece") ||
    nama.includes("blazer kasual") ||
    nama.includes("bomber") ||
    nama.includes("hoodie") ||
    nama.includes("blazer")
  ) {
    return "/garments/garment-1%20(1).jpg";
  }

  if (nama.includes("celana chino") || nama.includes("chino")) {
    return "/garments/garment-1%20(2).jpg";
  }

  if (
    nama.includes("celana jeans dark blue") ||
    (nama.includes("jeans") &&
      (nama.includes("dark") ||
        nama.includes("blue") ||
        nama.includes("biru") ||
        warna.includes("blue") ||
        warna.includes("biru")))
  ) {
    return "/garments/garment-1%20(5).jpg";
  }

  if (
    nama.includes("celana bahan hitam") ||
    nama.includes("celana bahan") ||
    (nama.includes("celana") &&
      (nama.includes("hitam") || warna.includes("hitam")))
  ) {
    return "/garments/garment-1%20(15).jpg";
  }

  if (nama.includes("sneakers putih klasik") || nama.includes("sneaker")) {
    return "/garments/garment-1%20(6).jpg";
  }

  if (
    nama.includes("sandal slide") ||
    nama.includes("crocs") ||
    nama.includes("sandal") ||
    nama.includes("slide")
  ) {
    return "/garments/garment-1%20(3).jpg";
  }

  // Category-based fallbacks for newly added items without custom photo
  if (kategori === "aksesoris") {
    return FALLBACK_STUDIO_PHOTO;
  }

  if (kategori === "outer") {
    return "/garments/garment-1%20(1).jpg";
  }

  if (kategori === "atasan") {
    if (nama.includes("kemeja") || nama.includes("flanel")) {
      return "/garments/garment-1%20(4).jpg";
    }
    if (nama.includes("hitam") || warna.includes("hitam")) {
      return "/garments/garment-1%20(10).jpg";
    }
  }

  if (kategori === "bawahan") {
    if (nama.includes("hitam") || warna.includes("hitam")) {
      return "/garments/garment-1%20(15).jpg";
    }
    if (nama.includes("jeans") || nama.includes("denim")) {
      return "/garments/garment-1%20(5).jpg";
    }
    if (
      nama.includes("cream") ||
      warna.includes("cream") ||
      nama.includes("chino")
    ) {
      return "/garments/garment-1%20(2).jpg";
    }
  }

  if (kategori === "alas kaki") {
    if (
      nama.includes("sandal") ||
      nama.includes("slide") ||
      nama.includes("crocs")
    ) {
      return "/garments/garment-1%20(3).jpg";
    }
    if (nama.includes("sepatu") || nama.includes("sneaker")) {
      return "/garments/garment-1%20(6).jpg";
    }
  }

  return FALLBACK_STUDIO_PHOTO;
}

const FILTER_TABS: FilterCategory[] = [
  "Semua",
  "Atasan",
  "Bawahan",
  "Outer",
  "Alas Kaki",
  "Aksesoris",
];

export default function DigitalWardrobeTab() {
  const {
    items,
    cuacaAktif,
    addItem,
    updateItem,
    deleteItem,
    resetWardrobe,
    setActiveTab,
  } = useWardrobe();

  const [selectedCategory, setSelectedCategory] =
    useState<FilterCategory>("Semua");
  const [searchQuery, setSearchQuery] = useState("");
  const [onlyCurrentWeather, setOnlyCurrentWeather] = useState(false);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<"add" | "edit">("add");
  const [editingItem, setEditingItem] = useState<GarmentItem | null>(null);

  // Safe inline delete confirmation ID
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Subtle status toast
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3000);
  };

  // Summary statistics per category
  const stats = useMemo(() => {
    const counts: Record<FilterCategory, number> & { weatherReady: number } = {
      Semua: items.length,
      Atasan: 0,
      Bawahan: 0,
      Outer: 0,
      "Alas Kaki": 0,
      Aksesoris: 0,
      weatherReady: 0,
    };
    for (const item of items) {
      counts[item.kategori] = (counts[item.kategori] || 0) + 1;
      if (isItemWeatherCompatible(item, cuacaAktif)) {
        counts.weatherReady += 1;
      }
    }
    return counts;
  }, [items, cuacaAktif]);

  // Filtered items
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (selectedCategory !== "Semua" && item.kategori !== selectedCategory) {
        return false;
      }
      if (onlyCurrentWeather && !isItemWeatherCompatible(item, cuacaAktif)) {
        return false;
      }
      if (!q) return true;
      const colorName = getColorNameFromHex(
        item.warnaHex,
        item.warnaNama
      ).toLowerCase();
      const formalityName = FORMALITY_LABELS[item.formalitas].toLowerCase();
      const weatherStr = formatWeatherList(item.cuaca).toLowerCase();
      return (
        item.nama.toLowerCase().includes(q) ||
        item.kategori.toLowerCase().includes(q) ||
        item.motif.toLowerCase().includes(q) ||
        colorName.includes(q) ||
        formalityName.includes(q) ||
        weatherStr.includes(q)
      );
    });
  }, [items, selectedCategory, onlyCurrentWeather, cuacaAktif, searchQuery]);

  const handleOpenAdd = () => {
    setEditingItem(null);
    setModalMode("add");
    setModalOpen(true);
  };

  const handleOpenEdit = (item: GarmentItem) => {
    setEditingItem(item);
    setModalMode("edit");
    setModalOpen(true);
  };

  const handleSaveModal = (data: Omit<GarmentItem, "id" | "createdAt">) => {
    if (modalMode === "edit" && editingItem) {
      updateItem(editingItem.id, data);
      showToast(`Atribut "${data.nama}" berhasil diperbarui.`);
    } else {
      addItem(data);
      showToast(`"${data.nama}" ditambahkan ke Lemari Digital.`);
    }
  };

  const handleDeleteConfirmed = (item: GarmentItem) => {
    deleteItem(item.id);
    setConfirmDeleteId(null);
    showToast(`"${item.nama}" telah dihapus dari lemari.`);
  };

  return (
    <section className="space-y-6">
      {/* Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-20 md:bottom-6 right-4 left-4 sm:left-auto sm:w-auto z-40 flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-[#0F5132] text-white text-xs sm:text-sm font-semibold shadow-lg"
        >
          <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Editorial Hero & Primary Action Row */}
      <div className="bg-[#FFFFFF] rounded-3xl border border-[#E2E8F0] p-5 sm:p-7 shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-[#0F5132]/8 text-[#0F5132] text-xs font-semibold">
              <span>Prinsip Wardrobe-First</span>
              <span className="w-1 h-1 rounded-full bg-[#10B981]" />
              <span>Maksimalkan Koleksi Pribadi</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
              Lemari Pakaian Digital Anda
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Kelola dan digitalisasi pakaian milik Anda terlebih dahulu. AI Vision mengekstrak atribut pakaian secara otomatis agar setiap item siap dipadupadankan sesuai cuaca dan agenda.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleOpenAdd}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-2xl bg-[#0F5132] hover:bg-[#0c4128] active:scale-[0.99] text-white text-sm font-bold shadow-sm transition-all cursor-pointer"
            >
              <Plus className="w-5 h-5 text-[#10B981]" />
              <span>+ Tambah Pakaian</span>
            </button>
          </div>
        </div>

        {/* Category Summary Statistics (6 Cards including Aksesoris) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mt-6 pt-6 border-t border-[#E2E8F0]">
          {/* Total */}
          <button
            type="button"
            onClick={() => setSelectedCategory("Semua")}
            className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
              selectedCategory === "Semua"
                ? "bg-[#0F5132] text-white border-[#0F5132]"
                : "bg-[#F8FAFC] hover:bg-white text-[#0F172A] border-[#E2E8F0]"
            }`}
          >
            <div className="flex items-center justify-between">
              <span
                className={`text-xs font-semibold ${
                  selectedCategory === "Semua"
                    ? "text-emerald-100"
                    : "text-slate-500"
                }`}
              >
                Total Koleksi
              </span>
              <Sparkles
                className={`w-4 h-4 ${
                  selectedCategory === "Semua"
                    ? "text-[#F59E0B]"
                    : "text-[#0F5132]"
                }`}
              />
            </div>
            <p className="text-2xl font-bold mt-1">{stats.Semua}</p>
            <p
              className={`text-[11px] mt-0.5 truncate ${
                selectedCategory === "Semua"
                  ? "text-emerald-100/90"
                  : "text-slate-500"
              }`}
            >
              {stats.weatherReady} cocok {cuacaAktif}
            </p>
          </button>

          {/* Atasan */}
          <button
            type="button"
            onClick={() => setSelectedCategory("Atasan")}
            className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
              selectedCategory === "Atasan"
                ? "bg-[#0F5132] text-white border-[#0F5132]"
                : "bg-[#F8FAFC] hover:bg-white text-[#0F172A] border-[#E2E8F0]"
            }`}
          >
            <div className="flex items-center justify-between">
              <span
                className={`text-xs font-semibold ${
                  selectedCategory === "Atasan"
                    ? "text-emerald-100"
                    : "text-slate-500"
                }`}
              >
                Atasan
              </span>
              <Shirt
                className={`w-4 h-4 ${
                  selectedCategory === "Atasan"
                    ? "text-[#10B981]"
                    : "text-slate-400"
                }`}
              />
            </div>
            <p className="text-2xl font-bold mt-1">{stats.Atasan}</p>
            <p
              className={`text-[11px] mt-0.5 truncate ${
                selectedCategory === "Atasan"
                  ? "text-emerald-100/90"
                  : "text-slate-500"
              }`}
            >
              Kemeja & Kaos
            </p>
          </button>

          {/* Bawahan */}
          <button
            type="button"
            onClick={() => setSelectedCategory("Bawahan")}
            className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
              selectedCategory === "Bawahan"
                ? "bg-[#0F5132] text-white border-[#0F5132]"
                : "bg-[#F8FAFC] hover:bg-white text-[#0F172A] border-[#E2E8F0]"
            }`}
          >
            <div className="flex items-center justify-between">
              <span
                className={`text-xs font-semibold ${
                  selectedCategory === "Bawahan"
                    ? "text-emerald-100"
                    : "text-slate-500"
                }`}
              >
                Bawahan
              </span>
              <span
                className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                  selectedCategory === "Bawahan"
                    ? "bg-white/15 text-white"
                    : "bg-slate-200/70 text-slate-600"
                }`}
              >
                Celana
              </span>
            </div>
            <p className="text-2xl font-bold mt-1">{stats.Bawahan}</p>
            <p
              className={`text-[11px] mt-0.5 truncate ${
                selectedCategory === "Bawahan"
                  ? "text-emerald-100/90"
                  : "text-slate-500"
              }`}
            >
              Chino, Jeans & Bahan
            </p>
          </button>

          {/* Outer */}
          <button
            type="button"
            onClick={() => setSelectedCategory("Outer")}
            className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
              selectedCategory === "Outer"
                ? "bg-[#0F5132] text-white border-[#0F5132]"
                : "bg-[#F8FAFC] hover:bg-white text-[#0F172A] border-[#E2E8F0]"
            }`}
          >
            <div className="flex items-center justify-between">
              <span
                className={`text-xs font-semibold ${
                  selectedCategory === "Outer"
                    ? "text-emerald-100"
                    : "text-slate-500"
                }`}
              >
                Outer
              </span>
              <Layers
                className={`w-4 h-4 ${
                  selectedCategory === "Outer"
                    ? "text-[#10B981]"
                    : "text-slate-400"
                }`}
              />
            </div>
            <p className="text-2xl font-bold mt-1">{stats.Outer}</p>
            <p
              className={`text-[11px] mt-0.5 truncate ${
                selectedCategory === "Outer"
                  ? "text-emerald-100/90"
                  : "text-slate-500"
              }`}
            >
              Jaket, Blazer & Hoodie
            </p>
          </button>

          {/* Alas Kaki */}
          <button
            type="button"
            onClick={() => setSelectedCategory("Alas Kaki")}
            className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
              selectedCategory === "Alas Kaki"
                ? "bg-[#0F5132] text-white border-[#0F5132]"
                : "bg-[#F8FAFC] hover:bg-white text-[#0F172A] border-[#E2E8F0]"
            }`}
          >
            <div className="flex items-center justify-between">
              <span
                className={`text-xs font-semibold ${
                  selectedCategory === "Alas Kaki"
                    ? "text-emerald-100"
                    : "text-slate-500"
                }`}
              >
                Alas Kaki
              </span>
              <Footprints
                className={`w-4 h-4 ${
                  selectedCategory === "Alas Kaki"
                    ? "text-[#10B981]"
                    : "text-slate-400"
                }`}
              />
            </div>
            <p className="text-2xl font-bold mt-1">{stats["Alas Kaki"]}</p>
            <p
              className={`text-[11px] mt-0.5 truncate ${
                selectedCategory === "Alas Kaki"
                  ? "text-emerald-100/90"
                  : "text-slate-500"
              }`}
            >
              Sneakers & Sepatu
            </p>
          </button>

          {/* Aksesoris */}
          <button
            type="button"
            onClick={() => setSelectedCategory("Aksesoris")}
            className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
              selectedCategory === "Aksesoris"
                ? "bg-[#0F5132] text-white border-[#0F5132]"
                : "bg-[#F8FAFC] hover:bg-white text-[#0F172A] border-[#E2E8F0]"
            }`}
          >
            <div className="flex items-center justify-between">
              <span
                className={`text-xs font-semibold ${
                  selectedCategory === "Aksesoris"
                    ? "text-emerald-100"
                    : "text-slate-500"
                }`}
              >
                Aksesoris
              </span>
              <Glasses
                className={`w-4 h-4 ${
                  selectedCategory === "Aksesoris"
                    ? "text-[#10B981]"
                    : "text-slate-400"
                }`}
              />
            </div>
            <p className="text-2xl font-bold mt-1">{stats.Aksesoris}</p>
            <p
              className={`text-[11px] mt-0.5 truncate ${
                selectedCategory === "Aksesoris"
                  ? "text-emerald-100/90"
                  : "text-slate-500"
              }`}
            >
              Kacamata & Detail
            </p>
          </button>
        </div>
      </div>

      {/* Category Filter Pills + Search Input + Weather Match Toggle */}
      <div className="bg-[#FFFFFF] rounded-2xl border border-[#E2E8F0] p-4 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Scrollable Category Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0 no-scrollbar">
            {FILTER_TABS.map((tab) => {
              const isActive = selectedCategory === tab;
              const count = stats[tab];
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setSelectedCategory(tab)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition-all cursor-pointer ${
                    isActive
                      ? "bg-[#0F5132] text-white"
                      : "bg-[#F8FAFC] text-slate-600 hover:text-[#0F172A] border border-[#E2E8F0]"
                  }`}
                >
                  <span>{tab}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[11px] leading-none ${
                      isActive
                        ? "bg-white/20 text-white"
                        : "bg-white text-slate-500 border border-[#E2E8F0]"
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Search Bar & Weather Filter */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative flex-1 sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari pakaian, warna, motif..."
                aria-label="Cari item di lemari"
                className="w-full pl-10 pr-9 py-2 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#0F5132] transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Hapus kata kunci pencarian"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setOnlyCurrentWeather((prev) => !prev)}
              className={`inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer shrink-0 ${
                onlyCurrentWeather
                  ? "bg-[#10B981]/15 border-[#10B981] text-[#0F5132]"
                  : "bg-[#F8FAFC] border-[#E2E8F0] text-slate-600 hover:bg-white"
              }`}
            >
              <WeatherIcon condition={cuacaAktif} className="w-3.5 h-3.5" />
              <span>Cocok {cuacaAktif}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Garment Cards Grid (Uniform Height Cards) */}
      {filteredItems.length === 0 ? (
        <div className="bg-[#FFFFFF] rounded-3xl border border-[#E2E8F0] p-10 text-center max-w-lg mx-auto my-8 space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center mx-auto text-slate-400">
            <Shirt className="w-7 h-7" />
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-[#0F172A]">
              {items.length === 0
                ? "Lemari Digital Masih Kosong"
                : "Tidak Ada Item yang Cocok"}
            </h2>
            <p className="text-sm text-slate-500">
              {items.length === 0
                ? "Tambahkan pakaian pertama Anda dengan AI Vision atau pulihkan 16 koleksi awal."
                : "Coba ubah filter kategori, matikan filter cuaca, atau gunakan kata kunci pencarian lain."}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            {items.length === 0 ? (
              <>
                <button
                  type="button"
                  onClick={handleOpenAdd}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F5132] text-white text-sm font-semibold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Tambah Pakaian
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetWardrobe();
                    showToast("16 item awal berhasil dipulihkan.");
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-slate-700 text-sm font-semibold hover:bg-slate-100 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  Pulihkan 16 Item Awal
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory("Semua");
                  setSearchQuery("");
                  setOnlyCurrentWeather(false);
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F5132] text-white text-sm font-semibold cursor-pointer"
              >
                Tampilkan Semua Koleksi
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5 items-stretch">
          {filteredItems.map((item) => {
            const isWeatherCompatible = isItemWeatherCompatible(
              item,
              cuacaAktif
            );
            const isConfirmingDelete = confirmDeleteId === item.id;
            const colorLabel = getColorNameFromHex(
              item.warnaHex,
              item.warnaNama
            );
            const photoSrc = resolveWardrobeItemPhoto(item);

            return (
              <article
                key={item.id}
                className="group h-full flex flex-col bg-[#FFFFFF] rounded-2xl border border-[#E2E8F0] hover:border-[#10B981]/60 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:shadow-md transition-all overflow-hidden"
              >
                {/* Garment Studio Canvas */}
                <div className="relative h-52 shrink-0 bg-white border-b border-[#E2E8F0] p-4 flex items-center justify-center overflow-hidden">
                  {/* Category Pill Top-Left */}
                  <span className="z-10 absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-white/95 backdrop-blur-xs border border-[#E2E8F0] text-[11px] font-bold text-slate-700 shadow-2xs">
                    {item.kategori}
                  </span>

                  {/* Formality Badge Top-Right */}
                  <span
                    className={`z-10 absolute top-3 right-3 px-2.5 py-1 rounded-lg text-[11px] font-bold border shadow-2xs ${
                      item.formalitas >= 4
                        ? "bg-[#F59E0B]/15 text-amber-900 border-[#F59E0B]/35"
                        : "bg-white/95 text-[#0F5132] border-[#E2E8F0]"
                    }`}
                  >
                    Formalitas {item.formalitas}/5
                  </span>

                  {/* Real Studio Product Photo or Custom Uploaded Photo */}
                  <div className="w-full h-full bg-white flex items-center justify-center overflow-hidden">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={photoSrc}
                      alt={item.nama}
                      loading="lazy"
                      onError={(e) => {
                        const target = e.currentTarget;
                        if (!target.src.endsWith(FALLBACK_STUDIO_PHOTO)) {
                          target.src = FALLBACK_STUDIO_PHOTO;
                        }
                      }}
                      className="w-full h-full max-h-40 object-contain bg-white group-hover:scale-105 transition-transform duration-300"
                    />
                  </div>

                  {/* Dynamic Weather Compatibility Badge Bottom-Left */}
                  {isWeatherCompatible ? (
                    <span className="z-10 absolute bottom-2.5 left-3 max-w-[calc(100%-1.5rem)] truncate inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#ECFDF5] border border-[#10B981]/35 text-[#0F5132] text-[10px] font-semibold">
                      • Cocok {cuacaAktif}
                    </span>
                  ) : (
                    <span className="z-10 absolute bottom-2.5 left-3 max-w-[calc(100%-1.5rem)] truncate inline-flex items-center px-2.5 py-0.5 rounded-full bg-amber-50/95 border border-[#F59E0B]/35 text-amber-800 text-[10px] font-semibold">
                      • Kurang Pas ({cuacaAktif})
                    </span>
                  )}
                </div>

                {/* Garment Metadata Body (Uniform Height & Aligned Bottom Actions) */}
                <div className="p-4 flex-1 flex flex-col">
                  <h3
                    title={item.nama}
                    className="text-base font-bold text-[#0F172A] leading-snug truncate"
                  >
                    {item.nama}
                  </h3>
                  <p className="text-xs font-medium text-slate-500 mt-0.5 truncate">
                    Gaya {FORMALITY_LABELS[item.formalitas]} • Motif{" "}
                    {item.motif}
                  </p>

                  {/* Single-Line Color & Weather Attributes */}
                  <div className="flex items-center gap-2 mt-3 mb-4 min-w-0 overflow-hidden">
                    <span
                      title={colorLabel}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-xs font-medium text-slate-700 shrink-0 max-w-[46%]"
                    >
                      <span
                        className="w-3 h-3 rounded-full border border-slate-300 shrink-0"
                        style={{ backgroundColor: item.warnaHex }}
                      />
                      <span className="truncate">{colorLabel}</span>
                    </span>

                    <span
                      title={`Cuaca: ${formatWeatherList(item.cuaca)}`}
                      className="inline-flex items-center px-2.5 py-1 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-xs font-medium text-slate-600 min-w-0 flex-1"
                    >
                      <span className="truncate">
                        Cuaca: {formatWeatherList(item.cuaca)}
                      </span>
                    </span>
                  </div>

                  {/* Card Actions Pinned to Bottom (mt-auto) */}
                  {isConfirmingDelete ? (
                    <div className="mt-auto flex items-center justify-between gap-2 pt-3 border-t border-[#E2E8F0]">
                      <span className="text-xs font-semibold text-amber-800 truncate">
                        Hapus item ini?
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="h-9 px-2.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteConfirmed(item)}
                          className="h-9 px-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-xs font-semibold text-white cursor-pointer"
                        >
                          Ya, Hapus
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-auto flex items-center gap-2 pt-3 border-t border-[#E2E8F0]">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(item)}
                        className="h-9 flex-1 inline-flex items-center justify-center gap-1.5 px-3 rounded-xl bg-[#F8FAFC] hover:bg-[#0F5132] text-slate-700 hover:text-white border border-[#E2E8F0] hover:border-[#0F5132] text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Koreksi Atribut</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(item.id)}
                        aria-label={`Hapus ${item.nama}`}
                        className="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-xl bg-[#F8FAFC] hover:bg-red-50 text-slate-400 hover:text-red-600 border border-[#E2E8F0] hover:border-red-200 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Subtle Wardrobe-First Next Step Prompt */}
      <div className="bg-[#FFFFFF] rounded-2xl border border-[#E2E8F0] p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0F5132]/10 text-[#0F5132] flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <p className="text-sm font-bold text-[#0F172A]">
              {stats.Semua} Item Terindeks di Lemari Digital
            </p>
            <p className="text-xs text-slate-500">
              Data atribut ini menjadi fondasi bagi modul AI Stylist, 3D Studio, dan analisis celah lemari di Smart Shopping.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setActiveTab("stylist")}
          className="text-xs font-bold text-[#0F5132] hover:underline shrink-0 cursor-pointer"
        >
          Lihat Pratinjau Modul AI Stylist →
        </button>
      </div>

      {/* Add / Edit Garment Modal */}
      <GarmentModal
        isOpen={modalOpen}
        mode={modalMode}
        initialItem={editingItem}
        onClose={() => setModalOpen(false)}
        onSave={handleSaveModal}
      />
    </section>
  );
}
