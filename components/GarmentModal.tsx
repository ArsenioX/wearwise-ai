"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  X,
  Camera,
  ImagePlus,
  Sparkles,
  CheckCircle2,
  SlidersHorizontal,
  Check,
  Wand2,
  RotateCcw,
} from "lucide-react";
import GarmentIllustration from "@/components/GarmentIllustration";
import { getGarmentPhotoUrl } from "@/lib/garmentPhotos";
import {
  ALL_WEATHER,
  COLOR_PRESETS,
  FORMALITY_LABELS,
  getColorNameFromHex,
  type GarmentCategory,
  type GarmentItem,
  type GarmentPattern,
  type WeatherCondition,
} from "@/context/WardrobeContext";

interface SamplePreset {
  nama: string;
  kategori: GarmentCategory;
  warnaHex: string;
  warnaNama: string;
  motif: GarmentPattern;
  formalitas: 1 | 2 | 3 | 4 | 5;
  cuaca: WeatherCondition[];
}

const SAMPLE_PRESETS: SamplePreset[] = [
  {
    nama: "Kaos Polo Putih",
    kategori: "Atasan",
    warnaHex: "#FFFFFF",
    warnaNama: "Putih Bersih",
    motif: "Polos",
    formalitas: 3,
    cuaca: ["Cerah", "Mendung", "Ruangan Ber-AC"],
  },
  {
    nama: "Kaos Abu-Abu",
    kategori: "Atasan",
    warnaHex: "#64748B",
    warnaNama: "Abu-Abu Slate",
    motif: "Garis",
    formalitas: 2,
    cuaca: ["Cerah", "Mendung"],
  },
  {
    nama: "Celana Jeans Light Blue",
    kategori: "Bawahan",
    warnaHex: "#93C5FD",
    warnaNama: "Light Blue",
    motif: "Polos",
    formalitas: 2,
    cuaca: ["Cerah", "Mendung", "Ruangan Ber-AC"],
  },
  {
    nama: "Celana Pendek",
    kategori: "Bawahan",
    warnaHex: "#64748B",
    warnaNama: "Abu-Abu Slate",
    motif: "Polos",
    formalitas: 1,
    cuaca: ["Cerah", "Mendung"],
  },
];

const CATEGORIES: GarmentCategory[] = [
  "Atasan",
  "Bawahan",
  "Outer",
  "Alas Kaki",
  "Aksesoris",
];
const PATTERNS: GarmentPattern[] = ["Polos", "Garis", "Kotak-kotak"];

interface GarmentModalProps {
  isOpen: boolean;
  mode: "add" | "edit";
  initialItem?: GarmentItem | null;
  onClose: () => void;
  onSave: (data: Omit<GarmentItem, "id" | "createdAt">) => void;
}

function compressAndExtractColor(
  file: File
): Promise<{ dataUrl: string; hex: string }> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new window.Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const maxDim = 520;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve({
            dataUrl: reader.result as string,
            hex: "#0F5132",
          });
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);

        // Sample central garment area to estimate dominant fabric color
        const sx = Math.floor(w * 0.35);
        const sy = Math.floor(h * 0.35);
        const sw = Math.max(1, Math.floor(w * 0.3));
        const sh = Math.max(1, Math.floor(h * 0.3));
        const pixels = ctx.getImageData(sx, sy, sw, sh).data;
        let rSum = 0,
          gSum = 0,
          bSum = 0,
          count = 0;
        for (let i = 0; i < pixels.length; i += 16) {
          if (pixels[i + 3] > 128) {
            rSum += pixels[i];
            gSum += pixels[i + 1];
            bSum += pixels[i + 2];
            count++;
          }
        }
        let hex = "#1E293B";
        if (count > 0) {
          const r = Math.round(rSum / count)
            .toString(16)
            .padStart(2, "0");
          const g = Math.round(gSum / count)
            .toString(16)
            .padStart(2, "0");
          const b = Math.round(bSum / count)
            .toString(16)
            .padStart(2, "0");
          hex = `#${r}${g}${b}`.toUpperCase();
        }
        const compressedUrl = canvas.toDataURL("image/jpeg", 0.78);
        resolve({ dataUrl: compressedUrl, hex });
      };
      img.onerror = () =>
        resolve({ dataUrl: reader.result as string, hex: "#1E293B" });
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

function guessAttributesFromFilename(fileName: string): {
  nama: string;
  kategori: GarmentCategory;
  motif: GarmentPattern;
  formalitas: 1 | 2 | 3 | 4 | 5;
} {
  const clean = fileName.replace(/\.[^/.]+$/, "").replace(/[-_]+/g, " ").trim();
  const lower = clean.toLowerCase();

  let kategori: GarmentCategory = "Atasan";
  let formalitas: 1 | 2 | 3 | 4 | 5 = 3;
  let motif: GarmentPattern = "Polos";

  if (
    lower.includes("celana") ||
    lower.includes("jeans") ||
    lower.includes("chino") ||
    lower.includes("rok")
  ) {
    kategori = "Bawahan";
  } else if (
    lower.includes("jaket") ||
    lower.includes("blazer") ||
    lower.includes("coat") ||
    lower.includes("cardigan") ||
    lower.includes("hoodie") ||
    lower.includes("fleece") ||
    lower.includes("outer")
  ) {
    kategori = "Outer";
    formalitas = lower.includes("blazer") ? 5 : lower.includes("hoodie") ? 1 : 2;
  } else if (
    lower.includes("kacamata") ||
    lower.includes("glasses") ||
    lower.includes("aksesoris") ||
    lower.includes("topi") ||
    lower.includes("jam")
  ) {
    kategori = "Aksesoris";
    formalitas = 2;
  } else if (
    lower.includes("sepatu") ||
    lower.includes("sneaker") ||
    lower.includes("loafer") ||
    lower.includes("sandal")
  ) {
    kategori = "Alas Kaki";
    formalitas = 2;
  } else if (lower.includes("kemeja")) {
    formalitas = 4;
  } else if (lower.includes("kaos") || lower.includes("tee")) {
    formalitas = 1;
  }

  if (lower.includes("garis") || lower.includes("stripe")) {
    motif = "Garis";
  } else if (
    lower.includes("kotak") ||
    lower.includes("flanel") ||
    lower.includes("plaid")
  ) {
    motif = "Kotak-kotak";
  }

  const formattedName =
    clean.length > 2 && !/^img|dsc|photo|image|whatsapp/i.test(clean)
      ? clean.replace(/\b\w/g, (ch) => ch.toUpperCase())
      : `Pakaian ${kategori} Baru`;

  return { nama: formattedName, kategori, motif, formalitas };
}

let globalSampleCursor = 0;

export default function GarmentModal(props: GarmentModalProps) {
  if (!props.isOpen) return null;
  const instanceKey =
    props.mode === "edit" && props.initialItem
      ? `edit-${props.initialItem.id}`
      : "add-new";
  return <GarmentModalInner key={instanceKey} {...props} />;
}

function GarmentModalInner({
  mode,
  initialItem,
  onClose,
  onSave,
}: GarmentModalProps) {
  const isEdit = mode === "edit" && Boolean(initialItem);

  const [step, setStep] = useState<"upload" | "scanning" | "confirm">(
    isEdit ? "confirm" : "upload"
  );
  const [scanProgress, setScanProgress] = useState(0);

  // Form states initialized cleanly on mount
  const [nama, setNama] = useState(
    isEdit && initialItem ? initialItem.nama : ""
  );
  const [kategori, setKategori] = useState<GarmentCategory>(
    isEdit && initialItem ? initialItem.kategori : "Atasan"
  );
  const [warnaHex, setWarnaHex] = useState(
    isEdit && initialItem ? initialItem.warnaHex : "#0F5132"
  );
  const [warnaNama, setWarnaNama] = useState(
    isEdit && initialItem
      ? initialItem.warnaNama || getColorNameFromHex(initialItem.warnaHex)
      : "Emerald Tua"
  );
  const [motif, setMotif] = useState<GarmentPattern>(
    isEdit && initialItem ? initialItem.motif : "Polos"
  );
  const [formalitas, setFormalitas] = useState<1 | 2 | 3 | 4 | 5>(
    isEdit && initialItem ? initialItem.formalitas : 3
  );
  const [cuaca, setCuaca] = useState<WeatherCondition[]>(
    isEdit && initialItem && initialItem.cuaca.length > 0
      ? initialItem.cuaca
      : [...ALL_WEATHER]
  );
  const [fotoUrl, setFotoUrl] = useState<string | undefined>(
    isEdit && initialItem ? initialItem.fotoUrl : undefined
  );
  const [gunakanFotoAsli, setGunakanFotoAsli] = useState<boolean>(
    isEdit && initialItem
      ? initialItem.gunakanFotoAsli ?? Boolean(initialItem.fotoUrl)
      : false
  );
  const [errorMsg, setErrorMsg] = useState("");

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const scanTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const progressIntervalRef = useRef<ReturnType<typeof setInterval> | null>(
    null
  );

  const clearTimers = () => {
    if (scanTimerRef.current) clearTimeout(scanTimerRef.current);
    if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);
  };

  useEffect(() => {
    return () => clearTimers();
  }, []);

  const runAiVisionScan = (extracted: {
    nama: string;
    kategori: GarmentCategory;
    warnaHex: string;
    warnaNama: string;
    motif: GarmentPattern;
    formalitas: 1 | 2 | 3 | 4 | 5;
    cuaca: WeatherCondition[];
    fotoUrl?: string;
  }) => {
    clearTimers();
    setNama(extracted.nama);
    setKategori(extracted.kategori);
    setWarnaHex(extracted.warnaHex);
    setWarnaNama(extracted.warnaNama);
    setMotif(extracted.motif);
    setFormalitas(extracted.formalitas);
    setCuaca(extracted.cuaca);
    setFotoUrl(extracted.fotoUrl);
    setGunakanFotoAsli(Boolean(extracted.fotoUrl));

    setStep("scanning");
    setScanProgress(8);

    const startTime = Date.now();
    const duration = 1500; // 1.5 seconds as specified

    progressIntervalRef.current = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const pct = Math.min(98, Math.round((elapsed / duration) * 100));
      setScanProgress(pct);
    }, 60);

    scanTimerRef.current = setTimeout(() => {
      if (progressIntervalRef.current)
        clearInterval(progressIntervalRef.current);
      setScanProgress(100);
      setStep("confirm");
    }, duration);
  };

  const handleFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const { dataUrl, hex } = await compressAndExtractColor(file);
    const guessed = guessAttributesFromFilename(file.name);

    runAiVisionScan({
      nama: guessed.nama,
      kategori: guessed.kategori,
      warnaHex: hex,
      warnaNama: getColorNameFromHex(hex),
      motif: guessed.motif,
      formalitas: guessed.formalitas,
      cuaca: [...ALL_WEATHER],
      fotoUrl: dataUrl,
    });

    e.target.value = "";
  };

  const handleSampleSelect = (preset?: SamplePreset) => {
    const chosen =
      preset || SAMPLE_PRESETS[globalSampleCursor % SAMPLE_PRESETS.length];
    if (!preset) {
      globalSampleCursor += 1;
    }
    runAiVisionScan({
      ...chosen,
      cuaca: [...chosen.cuaca],
      fotoUrl: undefined,
    });
  };

  const toggleWeather = (cond: WeatherCondition) => {
    setCuaca((prev) => {
      if (prev.includes(cond)) {
        if (prev.length === 1) return prev; // Keep at least 1 weather tag
        return prev.filter((c) => c !== cond);
      }
      return [...prev, cond];
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nama.trim()) {
      setErrorMsg("Mohon isi nama pakaian terlebih dahulu.");
      return;
    }
    onSave({
      nama: nama.trim(),
      kategori,
      warnaHex,
      warnaNama: warnaNama.trim() || getColorNameFromHex(warnaHex),
      motif,
      formalitas,
      cuaca: cuaca.length > 0 ? cuaca : [...ALL_WEATHER],
      fotoUrl,
      gunakanFotoAsli: Boolean(fotoUrl && gunakanFotoAsli),
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/45 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="garment-modal-title"
    >
      {/* Backdrop click to close */}
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />

      {/* Mobile Drawer / Desktop Clean Editorial Modal */}
      <div className="relative z-10 w-full sm:max-w-xl max-h-[92dvh] flex flex-col bg-[#FFFFFF] rounded-t-3xl sm:rounded-3xl border border-[#E2E8F0] shadow-2xl overflow-hidden">
        {/* Mobile drag handle indicator */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <span className="w-10 h-1 rounded-full bg-slate-300" />
        </div>

        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-[#E2E8F0] bg-[#FFFFFF]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#0F5132]/10 flex items-center justify-center text-[#0F5132]">
              {mode === "edit" ? (
                <SlidersHorizontal className="w-4 h-4" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
            </div>
            <div>
              <h2
                id="garment-modal-title"
                className="text-base sm:text-lg font-bold text-[#0F172A] leading-tight"
              >
                {mode === "edit"
                  ? "Koreksi Atribut Pakaian"
                  : step === "upload"
                  ? "Tambah Pakaian ke Lemari"
                  : step === "scanning"
                  ? "Pemindaian AI Vision"
                  : "Konfirmasi & Koreksi Atribut"}
              </h2>
              <p className="text-xs text-slate-500">
                {mode === "edit"
                  ? "Perbarui detail pakaian agar rekomendasi AI tetap akurat"
                  : step === "upload"
                  ? "Foto pakaian Anda atau gunakan sampel demo cepat"
                  : step === "scanning"
                  ? "Menganalisis struktur visual pakaian..."
                  : "Periksa & koreksi hasil ekstraksi AI sebelum disimpan"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panel"
            className="p-2 rounded-xl text-slate-400 hover:text-[#0F172A] hover:bg-[#F8FAFC] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          {/* STEP 1: UPLOAD OR QUICK SAMPLE */}
          {step === "upload" && (
            <div className="space-y-5">
              {/* Hidden file inputs: Camera (capture="environment") + Gallery */}
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleFileSelected}
                className="hidden"
              />
              <input
                ref={galleryInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileSelected}
                className="hidden"
              />

              {/* Camera & Gallery Upload Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="flex flex-col items-center justify-center gap-2.5 p-5 rounded-2xl border-2 border-dashed border-[#0F5132]/35 bg-[#0F5132]/[0.03] hover:bg-[#0F5132]/[0.07] transition-colors text-center cursor-pointer group"
                >
                  <div className="w-12 h-12 rounded-2xl bg-[#0F5132] text-white flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform">
                    <Camera className="w-6 h-6" />
                  </div>
                  <div>
                    <span className="block text-sm font-bold text-[#0F172A]">
                      Ambil Foto Kamera HP
                    </span>
                    <span className="block text-xs text-slate-500 mt-0.5">
                      Gunakan kamera langsung untuk memindai pakaian
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => galleryInputRef.current?.click()}
                  className="flex flex-col items-center justify-center gap-2.5 p-5 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-slate-100/80 transition-colors text-center cursor-pointer group"
                >
                  <div className="w-12 h-12 rounded-2xl bg-white border border-[#E2E8F0] text-[#0F5132] flex items-center justify-center shadow-2xs group-hover:scale-105 transition-transform">
                    <ImagePlus className="w-6 h-6" />
                  </div>
                  <div>
                    <span className="block text-sm font-bold text-[#0F172A]">
                      Pilih dari Galeri Foto
                    </span>
                    <span className="block text-xs text-slate-500 mt-0.5">
                      Unggah foto pakaian berformat JPG, PNG, atau WebP
                    </span>
                  </div>
                </button>
              </div>

              {/* Divider */}
              <div className="relative flex items-center py-1">
                <div className="grow border-t border-[#E2E8F0]" />
                <span className="shrink-0 mx-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Atau Simulasi Demo Instan
                </span>
                <div className="grow border-t border-[#E2E8F0]" />
              </div>

              {/* Quick Demo Sample Section */}
              <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-4 space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-[#0F172A] flex items-center gap-1.5">
                      <Wand2 className="w-4 h-4 text-[#10B981]" />
                      Simulasi Tanpa Kamera
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Uji kecepatan ekstraksi AI Vision menggunakan sampel pakaian siap pakai.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSampleSelect()}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F5132] hover:bg-[#0c4128] text-white text-xs sm:text-sm font-semibold shadow-xs transition-colors shrink-0 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4 text-[#F59E0B]" />
                    Gunakan Sampel Baju Cepat
                  </button>
                </div>

                {/* Preset Miniature Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                  {SAMPLE_PRESETS.map((sample) => {
                    const samplePhoto = getGarmentPhotoUrl(sample);
                    return (
                      <button
                        key={sample.nama}
                        type="button"
                        onClick={() => handleSampleSelect(sample)}
                        className="flex flex-col items-center p-2.5 rounded-xl bg-white border border-[#E2E8F0] hover:border-[#10B981] transition-all text-center group cursor-pointer"
                      >
                        <div className="w-14 h-14 mb-1.5 flex items-center justify-center bg-white group-hover:scale-105 transition-transform">
                          {samplePhoto ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={samplePhoto}
                              alt={sample.nama}
                              className="w-full h-full object-contain bg-white"
                            />
                          ) : (
                            <GarmentIllustration
                              kategori={sample.kategori}
                              warnaHex={sample.warnaHex}
                              motif={sample.motif}
                              nama={sample.nama}
                            />
                          )}
                        </div>
                        <span className="text-[11px] font-semibold text-[#0F172A] line-clamp-1">
                          {sample.nama}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {sample.motif}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: AI VISION 1.5s SCANNING SIMULATION */}
          {step === "scanning" && (
            <div className="py-6 flex flex-col items-center text-center space-y-5">
              <div className="relative w-44 h-44 rounded-3xl bg-[#F8FAFC] border-2 border-[#10B981]/50 flex items-center justify-center overflow-hidden p-4 shadow-inner">
                {fotoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={fotoUrl}
                    alt="Pratinjau pakaian dipindai"
                    className="w-full h-full object-contain rounded-xl"
                  />
                ) : (
                  <GarmentIllustration
                    kategori={kategori}
                    warnaHex={warnaHex}
                    motif={motif}
                    nama={nama}
                    className="w-32 h-32"
                  />
                )}

                {/* Editorial Scanning Laser Line */}
                <div className="absolute inset-x-3 top-6 h-12 rounded-lg bg-gradient-to-b from-[#10B981]/25 to-transparent border-t-2 border-[#10B981] animate-scan-line pointer-events-none" />

                {/* Corner Viewfinder Brackets */}
                <span className="absolute top-3 left-3 w-4 h-4 border-t-2 border-l-2 border-[#0F5132] rounded-tl-md" />
                <span className="absolute top-3 right-3 w-4 h-4 border-t-2 border-r-2 border-[#0F5132] rounded-tr-md" />
                <span className="absolute bottom-3 left-3 w-4 h-4 border-b-2 border-l-2 border-[#0F5132] rounded-bl-md" />
                <span className="absolute bottom-3 right-3 w-4 h-4 border-b-2 border-r-2 border-[#0F5132] rounded-br-md" />
              </div>

              <div className="w-full max-w-sm space-y-2.5">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#0F5132]/10 text-[#0F5132] text-xs font-semibold">
                  <Sparkles className="w-3.5 h-3.5 animate-spin" />
                  <span>Memproses {scanProgress}%</span>
                </div>
                <p className="text-sm sm:text-base font-semibold text-[#0F172A]">
                  AI Vision mengekstrak kategori, warna, dan motif...
                </p>
                <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden border border-[#E2E8F0]">
                  <div
                    className="h-full bg-[#10B981] transition-all duration-100 ease-out rounded-full"
                    style={{ width: `${scanProgress}%` }}
                  />
                </div>
                <p className="text-xs text-slate-500">
                  Mencocokkan siluet kain, spektrum warna, dan tingkat formalitas.
                </p>
              </div>
            </div>
          )}

          {/* STEP 3: CONFIRMATION & ATTRIBUTE CORRECTION FORM */}
          {step === "confirm" && (
            <form
              id="garment-confirm-form"
              onSubmit={handleSubmit}
              className="space-y-5"
            >
              {/* AI Vision Notice Banner (in Add mode) */}
              {mode === "add" && (
                <div className="flex items-start justify-between gap-3 p-3.5 rounded-2xl bg-[#10B981]/10 border border-[#10B981]/30">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#0F5132] mt-0.5 shrink-0" />
                    <p className="text-xs text-[#0F172A] leading-relaxed">
                      <span className="font-bold text-[#0F5132]">
                        Ekstraksi AI Vision selesai.
                      </span>{" "}
                      Silakan tinjau dan koreksi atribut di bawah ini bila diperlukan sebelum menyimpan.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStep("upload")}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F5132] hover:underline shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Foto Ulang
                  </button>
                </div>
              )}

              {/* Live Garment Preview Card */}
              <div className="flex items-center gap-4 p-4 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0]">
                <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl bg-white border border-[#E2E8F0] flex items-center justify-center p-2 shrink-0 overflow-hidden">
                  {fotoUrl && gunakanFotoAsli ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={fotoUrl}
                      alt={nama}
                      className="w-full h-full object-contain rounded-xl"
                    />
                  ) : (
                    <GarmentIllustration
                      kategori={kategori}
                      warnaHex={warnaHex}
                      motif={motif}
                      nama={nama}
                    />
                  )}
                </div>

                <div className="flex-1 min-w-0 space-y-1.5">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#0F5132]/10 text-[#0F5132]">
                    {kategori} • {motif}
                  </span>
                  <h3 className="text-sm sm:text-base font-bold text-[#0F172A] truncate">
                    {nama || "Pakaian Tanpa Nama"}
                  </h3>
                  <div className="flex items-center gap-2 text-xs text-slate-600">
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-slate-300 shrink-0"
                      style={{ backgroundColor: warnaHex }}
                    />
                    <span className="truncate">
                      {warnaNama || getColorNameFromHex(warnaHex)} ({warnaHex.toUpperCase()})
                    </span>
                  </div>

                  {fotoUrl && (
                    <button
                      type="button"
                      onClick={() => setGunakanFotoAsli((prev) => !prev)}
                      className="mt-1 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-[#E2E8F0] text-[11px] font-semibold text-slate-700 hover:border-[#0F5132] cursor-pointer"
                    >
                      {gunakanFotoAsli
                        ? "Gunakan Ilustrasi Vektor SVG"
                        : "Tampilkan Foto Asli"}
                    </button>
                  )}
                </div>
              </div>

              {errorMsg && (
                <p className="text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-3 py-2 rounded-xl">
                  {errorMsg}
                </p>
              )}

              {/* 1. Nama Pakaian */}
              <div>
                <label
                  htmlFor="input-nama-pakaian"
                  className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5"
                >
                  Nama Pakaian
                </label>
                <input
                  id="input-nama-pakaian"
                  type="text"
                  required
                  value={nama}
                  onChange={(e) => {
                    setNama(e.target.value);
                    if (errorMsg) setErrorMsg("");
                  }}
                  placeholder="Contoh: Kemeja Linen Putih"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-sm font-medium text-[#0F172A] focus:outline-none focus:bg-white focus:border-[#0F5132] transition-colors"
                />
              </div>

              {/* 2. Kategori */}
              <div>
                <span className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                  Kategori
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {CATEGORIES.map((kat) => {
                    const active = kategori === kat;
                    return (
                      <button
                        key={kat}
                        type="button"
                        onClick={() => setKategori(kat)}
                        className={`py-2.5 px-2.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer truncate ${
                          active
                            ? "bg-[#0F5132] text-white border-[#0F5132] shadow-2xs"
                            : "bg-[#F8FAFC] text-slate-700 border-[#E2E8F0] hover:bg-white"
                        }`}
                      >
                        {kat}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3. Warna Pakaian (Color Picker + Presets) */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    Warna Dominan
                  </span>
                  <span className="text-xs font-medium text-slate-500">
                    {warnaNama} ({warnaHex.toUpperCase()})
                  </span>
                </div>

                <div className="p-3.5 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-3">
                  {/* Preset Swatches */}
                  <div className="flex flex-wrap gap-2">
                    {COLOR_PRESETS.map((preset) => {
                      const isSelected =
                        warnaHex.toUpperCase() === preset.hex.toUpperCase();
                      return (
                        <button
                          key={preset.hex}
                          type="button"
                          title={preset.nama}
                          onClick={() => {
                            setWarnaHex(preset.hex);
                            setWarnaNama(preset.nama);
                          }}
                          className={`relative w-8 h-8 rounded-full border transition-transform cursor-pointer flex items-center justify-center ${
                            isSelected
                              ? "scale-110 ring-2 ring-[#0F5132] ring-offset-2 border-slate-400"
                              : "border-slate-300 hover:scale-105"
                          }`}
                          style={{ backgroundColor: preset.hex }}
                        >
                          {isSelected && (
                            <Check
                              className={`w-4 h-4 ${
                                ["#FFFFFF", "#F8FAFC", "#E7D8C9"].includes(
                                  preset.hex.toUpperCase()
                                )
                                  ? "text-[#0F172A]"
                                  : "text-white"
                              }`}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Custom HTML5 Color Picker + Color Label */}
                  <div className="flex items-center gap-3 pt-1 border-t border-[#E2E8F0]">
                    <label className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white border border-[#E2E8F0] cursor-pointer shrink-0">
                      <input
                        type="color"
                        value={warnaHex}
                        onChange={(e) => {
                          const nextHex = e.target.value.toUpperCase();
                          setWarnaHex(nextHex);
                          setWarnaNama(getColorNameFromHex(nextHex));
                        }}
                        className="w-6 h-6 rounded-md border-0 p-0 cursor-pointer bg-transparent"
                      />
                      <span className="text-xs font-semibold text-slate-700">
                        Pilih Kustom
                      </span>
                    </label>
                    <input
                      type="text"
                      value={warnaNama}
                      onChange={(e) => setWarnaNama(e.target.value)}
                      placeholder="Nama warna (mis. Olive)"
                      aria-label="Nama warna"
                      className="flex-1 min-w-0 px-3 py-1.5 rounded-xl bg-white border border-[#E2E8F0] text-xs font-medium text-[#0F172A] focus:outline-none focus:border-[#0F5132]"
                    />
                  </div>
                </div>
              </div>

              {/* 4. Motif */}
              <div>
                <span className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                  Motif Kain
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {PATTERNS.map((m) => {
                    const active = motif === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setMotif(m)}
                        className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-semibold border transition-all cursor-pointer ${
                          active
                            ? "bg-[#0F5132] text-white border-[#0F5132]"
                            : "bg-[#F8FAFC] text-slate-700 border-[#E2E8F0] hover:bg-white"
                        }`}
                      >
                        {m}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 5. Tingkat Formalitas 1-5 */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    Tingkat Formalitas (1–5)
                  </span>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#F59E0B]/15 text-amber-800">
                    Level {formalitas} • {FORMALITY_LABELS[formalitas]}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-2">
                  {([1, 2, 3, 4, 5] as const).map((lvl) => {
                    const active = formalitas === lvl;
                    return (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setFormalitas(lvl)}
                        className={`flex flex-col items-center py-2 px-1 rounded-xl border transition-all cursor-pointer ${
                          active
                            ? "bg-[#0F5132] text-white border-[#0F5132] shadow-2xs"
                            : "bg-[#F8FAFC] text-slate-700 border-[#E2E8F0] hover:bg-white"
                        }`}
                      >
                        <span className="text-sm font-bold">{lvl}</span>
                        <span
                          className={`text-[10px] truncate max-w-full px-1 ${
                            active ? "text-emerald-100" : "text-slate-400"
                          }`}
                        >
                          {FORMALITY_LABELS[lvl]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 6. Cocok Cuaca */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    Kesesuaian Cuaca
                  </span>
                  <button
                    type="button"
                    onClick={() => setCuaca([...ALL_WEATHER])}
                    className="text-xs font-semibold text-[#0F5132] hover:underline cursor-pointer"
                  >
                    Pilih Semua Cuaca
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {ALL_WEATHER.map((cond) => {
                    const selected = cuaca.includes(cond);
                    return (
                      <button
                        key={cond}
                        type="button"
                        onClick={() => toggleWeather(cond)}
                        className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold border transition-all cursor-pointer ${
                          selected
                            ? "bg-[#10B981]/12 text-[#0F5132] border-[#10B981]"
                            : "bg-[#F8FAFC] text-slate-600 border-[#E2E8F0] hover:bg-white"
                        }`}
                      >
                        <span>{cond}</span>
                        {selected && (
                          <Check className="w-4 h-4 text-[#0F5132] shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </form>
          )}
        </div>

        {/* Sticky Footer for Confirm/Edit Step */}
        {step === "confirm" && (
          <div className="px-5 sm:px-6 py-4 bg-[#F8FAFC] border-t border-[#E2E8F0] flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-white border border-[#E2E8F0] text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              form="garment-confirm-form"
              className="px-5 py-2.5 rounded-xl bg-[#0F5132] hover:bg-[#0c4128] text-white text-sm font-semibold shadow-xs transition-colors cursor-pointer"
            >
              {mode === "edit" ? "Simpan Koreksi" : "Simpan ke Lemari"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
