"use client";

import React from "react";
import {
  Sparkles,
  Layers,
  ShoppingBag,
  ArrowLeft,
  CheckCircle2,
  Compass,
  ShieldCheck,
  Sliders,
} from "lucide-react";
import GarmentIllustration from "@/components/GarmentIllustration";
import { WeatherIcon } from "@/components/AppHeader";
import {
  useWardrobe,
  isItemWeatherCompatible,
} from "@/context/WardrobeContext";

export function AIStylistPlaceholder() {
  const { items, cuacaAktif, currentWeather, setActiveTab } = useWardrobe();

  const matchingCount = items.filter((i) =>
    isItemWeatherCompatible(i, cuacaAktif)
  ).length;
  const sampleTop =
    items.find(
      (i) => i.kategori === "Atasan" && isItemWeatherCompatible(i, cuacaAktif)
    ) || items.find((i) => i.kategori === "Atasan");
  const sampleBottom =
    items.find(
      (i) => i.kategori === "Bawahan" && isItemWeatherCompatible(i, cuacaAktif)
    ) || items.find((i) => i.kategori === "Bawahan");
  const sampleShoe =
    items.find(
      (i) =>
        i.kategori === "Alas Kaki" && isItemWeatherCompatible(i, cuacaAktif)
    ) || items.find((i) => i.kategori === "Alas Kaki");

  return (
    <section className="space-y-6">
      <div className="bg-[#FFFFFF] rounded-3xl border border-[#E2E8F0] p-6 sm:p-8">
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F59E0B]/15 text-amber-900 text-xs font-bold">
            <Sparkles className="w-3.5 h-3.5 text-[#F59E0B]" />
            Modul Tahap Berikutnya
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-xs font-semibold text-slate-700">
            <WeatherIcon condition={currentWeather.id} className="w-3.5 h-3.5" />
            Konteks Aktif: {currentWeather.label}
          </span>
        </div>

        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
          AI Personal Stylist
        </h1>
        <p className="text-sm sm:text-base text-slate-600 mt-2 max-w-2xl leading-relaxed">
          Mesin rekomendasi padu padan pintar yang menyusun kombinasi pakaian langsung dari{" "}
          <strong className="text-[#0F172A]">{items.length} koleksi Lemari Digital</strong>{" "}
          Anda. Saat ini terdapat{" "}
          <strong className="text-[#0F5132]">{matchingCount} pakaian</strong>{" "}
          yang kompatibel untuk kondisi cuaca{" "}
          <strong className="text-[#0F172A]">{currentWeather.id}</strong>.
        </p>

        {/* Preview Architecture Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-6 pt-6 border-t border-[#E2E8F0]">
          <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-2">
            <Compass className="w-5 h-5 text-[#0F5132]" />
            <h2 className="text-sm font-bold text-[#0F172A]">
              Adaptif Cuaca & Aktivitas
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Menyesuaikan tingkat formalitas (1–5) dan ketebalan pakaian untuk rapat kantor, kuliah, hingga akhir pekan santai.
            </p>
          </div>
          <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-2">
            <Sliders className="w-5 h-5 text-[#10B981]" />
            <h2 className="text-sm font-bold text-[#0F172A]">
              Harmoni Warna & Motif
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Menghindari tabrakan motif berlebih dan memastikan keseimbangan palet warna netral serta aksen dari lemari Anda.
            </p>
          </div>
          <div className="p-4 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-2">
            <CheckCircle2 className="w-5 h-5 text-[#F59E0B]" />
            <h2 className="text-sm font-bold text-[#0F172A]">
              Alasan Pemilihan Jelas
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Setiap rekomendasi outfit disertai penjelasan singkat mengapa kombinasi tersebut nyaman dan serasi dipakai hari ini.
            </p>
          </div>
        </div>

        {/* Live Wardrobe Preview Strip */}
        {(sampleTop || sampleBottom || sampleShoe) && (
          <div className="mt-6 p-5 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0]">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
              Contoh Kandidat Pakaian dari Lemari Anda ({currentWeather.id})
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[sampleTop, sampleBottom, sampleShoe]
                .filter(Boolean)
                .map((g) =>
                  g ? (
                    <div
                      key={g.id}
                      className="flex items-center gap-3 p-3 rounded-xl bg-white border border-[#E2E8F0]"
                    >
                      <div className="w-12 h-12 shrink-0">
                        <GarmentIllustration
                          kategori={g.kategori}
                          warnaHex={g.warnaHex}
                          motif={g.motif}
                          nama={g.nama}
                        />
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold uppercase text-[#0F5132]">
                          {g.kategori}
                        </span>
                        <p className="text-xs font-bold text-[#0F172A] truncate">
                          {g.nama}
                        </p>
                      </div>
                    </div>
                  ) : null
                )}
            </div>
          </div>
        )}

        <div className="mt-6">
          <button
            type="button"
            onClick={() => setActiveTab("lemari")}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F5132] hover:bg-[#0c4128] text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali Kelola Lemari Digital</span>
          </button>
        </div>
      </div>
    </section>
  );
}

export function Studio3DPlaceholder() {
  const { items, selectedOutfit, setActiveTab } = useWardrobe();

  return (
    <section className="space-y-6">
      <div className="bg-[#FFFFFF] rounded-3xl border border-[#E2E8F0] p-6 sm:p-8">
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F59E0B]/15 text-amber-900 text-xs font-bold mb-3">
          <Layers className="w-3.5 h-3.5 text-[#F59E0B]" />
          Pratinjau Modul Visualisasi
        </span>

        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
          3D Virtual Fitting & Mix-and-Match Studio
        </h1>
        <p className="text-sm sm:text-base text-slate-600 mt-2 max-w-2xl leading-relaxed">
          Ruang simulasi visual interaktif untuk melihat proporsi siluet Atasan, Outer, Bawahan, dan Alas Kaki dari{" "}
          <strong className="text-[#0F172A]">{items.length} item lemari Anda</strong>{" "}
          pada manekin proporsional sebelum dikenakan.
        </p>

        {selectedOutfit && (
          <div className="mt-6 p-5 rounded-2xl bg-[#ECFDF5]/60 border border-[#10B981]/35 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[#0F5132]">
                Outfit Terpilih dari AI Stylist (#{selectedOutfit.peringkat} • Skor {selectedOutfit.skor}/100)
              </span>
              <span className="text-xs font-semibold text-slate-600">
                {selectedOutfit.acara} • {selectedOutfit.cuacaTarget}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {selectedOutfit.slots.map((slot) => (
                <div
                  key={`${slot.peran}-${slot.item.id}`}
                  className="flex items-center gap-3 p-3 rounded-xl bg-white border border-[#E2E8F0]"
                >
                  <div className="w-12 h-12 shrink-0">
                    <GarmentIllustration
                      kategori={slot.item.kategori}
                      warnaHex={slot.item.warnaHex}
                      motif={slot.item.motif}
                      nama={slot.item.nama}
                    />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold uppercase text-[#0F5132]">
                      {slot.peran}
                    </span>
                    <p className="text-xs font-bold text-[#0F172A] truncate">
                      {slot.item.nama}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-6 pt-6 border-t border-[#E2E8F0]">
          <div className="p-5 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-2">
            <h2 className="text-sm font-bold text-[#0F172A]">
              Simulasi Layering & Proporsi Warna
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Uji perpaduan kemeja atau kaos di balik jaket bomber maupun blazer kasual lengkap dengan rotasi panggung 360 derajat dan pencahayaan studio netral.
            </p>
          </div>
          <div className="p-5 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-2">
            <h2 className="text-sm font-bold text-[#0F172A]">
              Sinkronisasi Instan dengan Lemari Digital
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Setiap koreksi warna hex dan motif kain yang Anda simpan pada tab Lemari Digital otomatis diterapkan pada tekstur pakaian di 3D Studio.
            </p>
          </div>
        </div>

        <div className="mt-6">
          <button
            type="button"
            onClick={() => setActiveTab("lemari")}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F5132] hover:bg-[#0c4128] text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Siapkan Koleksi di Lemari Digital</span>
          </button>
        </div>
      </div>
    </section>
  );
}

export function SmartShoppingPlaceholder() {
  const { items, missingRequirement, setActiveTab } = useWardrobe();

  const outerCount = items.filter((i) => i.kategori === "Outer").length;
  const shoeCount = items.filter((i) => i.kategori === "Alas Kaki").length;

  return (
    <section className="space-y-6">
      <div className="bg-[#FFFFFF] rounded-3xl border border-[#E2E8F0] p-6 sm:p-8">
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0F5132]/10 text-[#0F5132] text-xs font-bold">
            <ShieldCheck className="w-3.5 h-3.5 text-[#10B981]" />
            Anti Impulsive Buying • Wardrobe-First
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F59E0B]/15 text-amber-900 text-xs font-bold">
            <ShoppingBag className="w-3.5 h-3.5 text-[#F59E0B]" />
            Modul Tahap Berikutnya
          </span>
        </div>

        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
          Smart Fashion Shopping (Analisis Celah Lemari)
        </h1>
        <p className="text-sm sm:text-base text-slate-600 mt-2 max-w-2xl leading-relaxed">
          Berbeda dari e-commerce konvensional, WearWise AI menganalisis celah fungsional pada lemari Anda terlebih dahulu—sehingga Anda hanya membeli pakaian esensial yang mampu melipatgandakan kombinasi outfit dari pakaian lama.
        </p>

        {missingRequirement && (
          <div className="mt-6 p-5 rounded-2xl bg-[#F59E0B]/10 border border-[#F59E0B]/35 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-950">
                Kebutuhan Teruskan dari AI Stylist ({missingRequirement.acara})
              </span>
              {missingRequirement.budgetMax !== null &&
                missingRequirement.budgetMax > 0 && (
                  <span className="px-2.5 py-0.5 rounded-lg bg-white border border-[#E2E8F0] text-xs font-bold text-[#0F172A]">
                    Budget Maks: Rp{missingRequirement.budgetMax.toLocaleString("id-ID")}
                  </span>
                )}
            </div>
            <p className="text-xs text-slate-700">{missingRequirement.alasanUtama}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              {missingRequirement.kebutuhan.map((keb, idx) => (
                <span
                  key={`${keb.kategori}-${idx}`}
                  className="px-3 py-1.5 rounded-xl bg-white border border-[#E2E8F0] text-xs font-semibold text-[#0F172A]"
                >
                  {keb.namaKebutuhan} (Formalitas ≥ {keb.minFormalitas}/5)
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="mt-6 p-5 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-3">
          <p className="text-xs font-bold uppercase tracking-wider text-[#0F5132]">
            Ringkasan Diagnostik Awal Lemari Saat Ini
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-700">
            <div className="p-3.5 rounded-xl bg-white border border-[#E2E8F0]">
              <span className="font-bold text-[#0F172A] block mb-1">
                Ketersediaan Alas Kaki ({shoeCount} item)
              </span>
              {shoeCount <= 1
                ? "Terdeteksi baru ada 1 alas kaki kasual. Menambahkan 1 sepatu formal/loafers akan membuka banyak kombinasi semi-formal baru."
                : "Koleksi alas kaki sudah mulai bervariasi untuk mendukung rotasi harian."}
            </div>
            <div className="p-3.5 rounded-xl bg-white border border-[#E2E8F0]">
              <span className="font-bold text-[#0F172A] block mb-1">
                Ketersediaan Outer ({outerCount} item)
              </span>
              Koleksi outer Anda siap dihitung skor keserasiannya (Compatibility Score) terhadap kemeja dan celana yang sudah dimiliki.
            </div>
          </div>
        </div>

        <div className="mt-6">
          <button
            type="button"
            onClick={() => setActiveTab("lemari")}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F5132] hover:bg-[#0c4128] text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Lengkapi Data Lemari Digital Terlebih Dahulu</span>
          </button>
        </div>
      </div>
    </section>
  );
}
