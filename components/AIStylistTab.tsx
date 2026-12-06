"use client";

import React, { useState, useMemo } from "react";
import {
  Sparkles,
  Code2,
  CheckCircle2,
  AlertTriangle,
  Layers,
  ShoppingBag,
  SlidersHorizontal,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Award,
  Info,
} from "lucide-react";
import { WeatherIcon } from "@/components/AppHeader";
import { getGarmentPhotoUrl } from "@/lib/garmentPhotos";
import {
  useWardrobe,
  FORMALITY_LABELS,
  getColorNameFromHex,
  type SelectedOutfit,
  type MissingRequirement,
} from "@/context/WardrobeContext";
import {
  BOBOT_SKOR,
  canRelaxFurther,
  formatRupiah,
  parseStylistPrompt,
  relaxStylistContext,
  solveOutfits,
  type OutfitCandidate,
  type SolverResult,
} from "@/lib/stylistEngine";

interface ScenarioPreset {
  id: string;
  judul: string;
  tag: string;
  prompt: string;
}

const SCENARIO_PRESETS: ScenarioPreset[] = [
  {
    id: "preset-presentasi",
    judul: "Presentasi Kuliah (Mendung)",
    tag: "Lolos 100% Lemari",
    prompt:
      "Presentasi kuliah pagi, cuaca mendung, gaya smart casual, tanpa belanja",
  },
  {
    id: "preset-hangout",
    judul: "Hangout Siang Terik",
    tag: "Kasual Streetwear • Santai",
    prompt: "Hangout santai siang terik, gaya kasual streetwear",
  },
  {
    id: "preset-wawancara",
    judul: "Wawancara Kerja Formal",
    tag: "Uji Deteksi Celah Lemari",
    prompt: "Wawancara kerja formal, wajib sepatu pantofel, budget 250rb",
  },
];

export default function AIStylistTab() {
  const {
    items,
    cuacaAktif,
    currentWeather,
    selectedOutfit,
    setSelectedOutfit,
    setMissingRequirement,
    setActiveTab,
  } = useWardrobe();

  const [promptInput, setPromptInput] = useState<string>(
    SCENARIO_PRESETS[0].prompt
  );
  const [submittedPrompt, setSubmittedPrompt] = useState<string | null>(
    SCENARIO_PRESETS[0].prompt
  );
  const [relaxLevel, setRelaxLevel] = useState<number>(0);
  const [showRawJson, setShowRawJson] = useState<boolean>(false);
  const [showConstraintAudit, setShowConstraintAudit] =
    useState<boolean>(false);
  const [confirmedOutfitKey, setConfirmedOutfitKey] = useState<string | null>(
    null
  );
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const triggerToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3500);
  };

  // Filter to items with a valid 1-to-1 studio or user-uploaded photo
  const photoVerifiedItems = useMemo(
    () => items.filter((item) => getGarmentPhotoUrl(item) !== null),
    [items]
  );

  // Compute deterministic solver output whenever submittedPrompt, cuacaAktif, photoVerifiedItems, or relaxLevel changes
  const hasilSolver: SolverResult | null = useMemo(() => {
    if (!submittedPrompt || !submittedPrompt.trim()) return null;
    const baseContext = parseStylistPrompt(submittedPrompt, cuacaAktif);
    const activeContext =
      relaxLevel > 0
        ? relaxStylistContext(baseContext, relaxLevel)
        : baseContext;
    return solveOutfits(activeContext, photoVerifiedItems);
  }, [submittedPrompt, cuacaAktif, photoVerifiedItems, relaxLevel]);

  const jsonOutputPreview = useMemo(() => {
    if (!hasilSolver) return "";
    const k = hasilSolver.konteks;
    return JSON.stringify(
      {
        acara: k.acara,
        minFormalitas: k.minFormalitas,
        wajibSepatuFormal: k.wajibSepatuFormal,
        cuacaTarget: k.cuacaTarget,
        sumberCuaca: k.sumberCuaca,
        gaya: k.gaya,
        budgetMax: k.budgetMax,
        tanpaBelanja: k.tanpaBelanja,
      },
      null,
      2
    );
  }, [hasilSolver]);

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!promptInput.trim()) return;
    setRelaxLevel(0);
    setConfirmedOutfitKey(null);
    setSubmittedPrompt(promptInput.trim());
  };

  const handleSelectPreset = (preset: ScenarioPreset) => {
    setPromptInput(preset.prompt);
    setRelaxLevel(0);
    setConfirmedOutfitKey(null);
    setSubmittedPrompt(preset.prompt);
  };

  const buildSelectedOutfitPayload = (
    kandidat: OutfitCandidate,
    peringkat: number,
    mode: "visualisasi" | "pakai-langsung",
    createdAt: string
  ): SelectedOutfit => {
    const konteks = hasilSolver!.konteks;
    return {
      id: `outfit-${peringkat}-${kandidat.key}`,
      peringkat,
      skor: kandidat.skor,
      subSkor: kandidat.subSkor,
      slots: kandidat.slots.map((s) => ({ peran: s.peran, item: s.item })),
      rataFormalitas: kandidat.rataFormalitas,
      acara: konteks.acara,
      gaya: konteks.gaya,
      cuacaTarget: konteks.cuacaTarget,
      penjelasan: kandidat.penjelasan,
      mode,
      promptAsli: submittedPrompt || promptInput,
      createdAt,
    };
  };

  const handleOpenIn3DStudio = (
    kandidat: OutfitCandidate,
    peringkat: number
  ) => {
    const payload = buildSelectedOutfitPayload(
      kandidat,
      peringkat,
      "visualisasi",
      new Date().toISOString()
    );
    setSelectedOutfit(payload);
    setActiveTab("studio3d");
  };

  const handleUseWithoutShopping = (
    kandidat: OutfitCandidate,
    peringkat: number
  ) => {
    const payload = buildSelectedOutfitPayload(
      kandidat,
      peringkat,
      "pakai-langsung",
      new Date().toISOString()
    );
    setSelectedOutfit(payload);
    setConfirmedOutfitKey(kandidat.key);
    triggerToast(
      `Outfit #${peringkat} siap digunakan dari lemari Anda tanpa belanja baru.`
    );
  };

  const handleRelaxConstraints = () => {
    setRelaxLevel((prev) => prev + 1);
    setConfirmedOutfitKey(null);
    triggerToast(
      "Batasan formalitas dilonggarkan untuk mencari alternatif terdekat di lemari."
    );
  };

  const handleResetStrictConstraints = () => {
    setRelaxLevel(0);
    setConfirmedOutfitKey(null);
  };

  const handleGoToSmartShopping = () => {
    if (!hasilSolver || !hasilSolver.kegagalan) return;
    const k = hasilSolver.konteks;
    const payload: MissingRequirement = {
      acara: k.acara,
      gaya: k.gaya,
      cuacaTarget: k.cuacaTarget,
      minFormalitas: k.minFormalitas,
      budgetMax: k.budgetMax,
      tanpaBelanja: k.tanpaBelanja,
      alasanUtama:
        hasilSolver.kegagalan.alasan[0] || hasilSolver.kegagalan.judul,
      kebutuhan: hasilSolver.kegagalan.kebutuhan,
      promptAsli: submittedPrompt || promptInput,
      createdAt: new Date().toISOString(),
    };
    setMissingRequirement(payload);
    setActiveTab("shopping");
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

      {/* 1. NATURAL LANGUAGE INPUT & SCENARIO PRESETS PANEL */}
      <div className="bg-[#FFFFFF] rounded-3xl border border-[#E2E8F0] p-5 sm:p-7 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-5">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-[#0F5132]/8 text-[#0F5132] text-xs font-semibold">
              <Sparkles className="w-3.5 h-3.5 text-[#10B981]" />
              <span>AI Personal Stylist • Deterministic Solver</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
              Rekomendasi Outfit dari Lemari Anda
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Ceritakan agenda, suasana cuaca, atau preferensi gaya Anda dalam bahasa sehari-hari. Sistem mengekstrak konteks terstruktur dan menyusun kombinasi terbaik dari{" "}
              <strong className="text-[#0F172A]">{photoVerifiedItems.length} koleksi Lemari Digital</strong>{" "}
              terlebih dahulu.
            </p>
          </div>

          <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] text-xs font-semibold text-slate-700 shrink-0 self-start">
            <WeatherIcon condition={cuacaAktif} className="w-4 h-4 shrink-0" />
            <span>Header: {currentWeather.label}</span>
          </div>
        </div>

        {/* Preset Scenario Chips */}
        <div className="space-y-2">
          <span className="block text-xs font-bold uppercase tracking-wider text-slate-500">
            Pilih Skenario Demo Cepat:
          </span>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {SCENARIO_PRESETS.map((preset, index) => {
              const isSelected =
                promptInput.trim().toLowerCase() ===
                preset.prompt.toLowerCase();
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectPreset(preset)}
                  className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between gap-1.5 ${
                    isSelected
                      ? "bg-[#0F5132]/6 border-[#0F5132] shadow-2xs"
                      : "bg-[#F8FAFC] hover:bg-white border-[#E2E8F0]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0F172A]">
                      {index + 1}. {preset.judul}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                        index === 2
                          ? "bg-[#F59E0B]/18 text-amber-900"
                          : "bg-[#10B981]/15 text-[#0F5132]"
                      }`}
                    >
                      {preset.tag}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 line-clamp-2 leading-snug">
                    &ldquo;{preset.prompt}&rdquo;
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Natural Language Textarea Form */}
        <form onSubmit={handleSubmitForm} className="space-y-3">
          <div>
            <label
              htmlFor="stylist-prompt-textarea"
              className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5"
            >
              Kebutuhan Gaya & Agenda Anda
            </label>
            <textarea
              id="stylist-prompt-textarea"
              rows={3}
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              placeholder="Contoh: Presentasi kuliah pagi, cuaca mendung, gaya smart casual, tanpa belanja..."
              className="w-full px-4 py-3 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#0F5132] transition-colors resize-none"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-slate-500">
              Jika cuaca tidak ditulis pada teks, sistem otomatis memakai cuaca simulasi di header (
              <strong className="text-slate-700">{cuacaAktif}</strong>).
            </p>
            <button
              type="submit"
              disabled={!promptInput.trim()}
              className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl bg-[#0F5132] hover:bg-[#0c4128] disabled:opacity-50 text-white text-sm font-bold shadow-sm transition-all cursor-pointer shrink-0"
            >
              <Sparkles className="w-4 h-4 text-[#F59E0B]" />
              <span>Susun Rekomendasi Outfit</span>
            </button>
          </div>
        </form>
      </div>

      {/* 2. TRANSPARENT STRUCTURED CONTEXT PANEL (JSON OUTPUT LLM) */}
      {hasilSolver && (
        <div className="bg-[#FFFFFF] rounded-3xl border border-[#E2E8F0] p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#0F5132]/10 text-[#0F5132] flex items-center justify-center shrink-0">
                <Code2 className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-bold text-[#0F172A]">
                  Konteks Terstruktur (JSON Output LLM)
                </h2>
                <p className="text-xs text-slate-500">
                  Parameter deterministik hasil ekstraksi prompt untuk Constraint Solver
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 self-start sm:self-auto">
              <span className="px-2.5 py-1 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-[11px] font-semibold text-slate-600">
                {hasilSolver.totalKombinasiDievaluasi} kombinasi diuji •{" "}
                <strong className="text-[#0F5132]">
                  {hasilSolver.totalKombinasiValid} valid
                </strong>
              </span>
              <button
                type="button"
                onClick={() => setShowRawJson((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F8FAFC] hover:bg-slate-100 border border-[#E2E8F0] text-xs font-semibold text-[#0F172A] transition-colors cursor-pointer"
              >
                <span>{showRawJson ? "Tutup JSON" : "Lihat JSON"}</span>
                {showRawJson ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          {/* Relaxation Notice Banner if user relaxed constraints */}
          {hasilSolver.konteks.catatanRelaksasi && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3.5 rounded-2xl bg-[#F59E0B]/12 border border-[#F59E0B]/35 text-xs text-amber-950">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-amber-700 shrink-0" />
                <span className="font-semibold">
                  {hasilSolver.konteks.catatanRelaksasi}
                </span>
              </div>
              <button
                type="button"
                onClick={handleResetStrictConstraints}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#0F5132] hover:underline shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Kembalikan Syarat Ketat
              </button>
            </div>
          )}

          {/* Structured Attribute Tags Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <div className="p-3 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0]">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                acara
              </span>
              <p className="text-xs sm:text-sm font-bold text-[#0F172A] mt-0.5 truncate">
                {hasilSolver.konteks.acara}
              </p>
            </div>

            <div className="p-3 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0]">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                minFormalitas
              </span>
              <p className="text-xs sm:text-sm font-bold text-[#0F172A] mt-0.5 truncate">
                {hasilSolver.konteks.minFormalitas}/5 (
                {FORMALITY_LABELS[hasilSolver.konteks.minFormalitas]})
              </p>
            </div>

            <div className="p-3 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0]">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                wajibSepatuFormal
              </span>
              <p
                className={`text-xs sm:text-sm font-bold mt-0.5 ${
                  hasilSolver.konteks.wajibSepatuFormal
                    ? "text-amber-800"
                    : "text-[#0F5132]"
                }`}
              >
                {hasilSolver.konteks.wajibSepatuFormal
                  ? "true (Wajib ≥4/5)"
                  : "false (Fleksibel)"}
              </p>
            </div>

            <div className="p-3 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0]">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                cuacaTarget
              </span>
              <p className="text-xs sm:text-sm font-bold text-[#0F172A] mt-0.5 truncate">
                {hasilSolver.konteks.cuacaTarget}{" "}
                <span className="text-[10px] font-medium text-slate-500">
                  ({hasilSolver.konteks.sumberCuaca})
                </span>
              </p>
            </div>

            <div className="p-3 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0]">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                gaya
              </span>
              <p className="text-xs sm:text-sm font-bold text-[#0F172A] mt-0.5 truncate">
                {hasilSolver.konteks.gaya}
              </p>
            </div>

            <div className="p-3 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0]">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                budgetMax
              </span>
              <p className="text-xs sm:text-sm font-bold text-[#0F172A] mt-0.5 truncate">
                {hasilSolver.konteks.budgetMax === 0
                  ? "Rp0 (Tanpa Belanja)"
                  : hasilSolver.konteks.budgetMax !== null
                  ? formatRupiah(hasilSolver.konteks.budgetMax)
                  : "Tidak Dibatasi"}
              </p>
            </div>
          </div>

          {/* Expandable Raw JSON Output Block */}
          {showRawJson && (
            <div className="rounded-2xl bg-[#0F172A] text-slate-100 p-4 overflow-x-auto border border-slate-800">
              <pre className="text-xs font-mono leading-relaxed">
                {jsonOutputPreview}
              </pre>
            </div>
          )}

          {/* Collapsible Hard Constraint Filter Audit */}
          {hasilSolver.itemDitolak.length > 0 && (
            <div className="pt-1 border-t border-[#E2E8F0]">
              <button
                type="button"
                onClick={() => setShowConstraintAudit((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#0F5132] cursor-pointer"
              >
                <Info className="w-3.5 h-3.5 text-[#0F5132]" />
                <span>
                  Audit Hard Constraints ({hasilSolver.itemDitolak.length} item disaring/dilewati otomatis)
                </span>
                {showConstraintAudit ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>

              {showConstraintAudit && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2.5">
                  {hasilSolver.itemDitolak.map((entry) => (
                    <div
                      key={`${entry.item.id}-${entry.status}`}
                      className="flex items-start gap-2.5 p-2.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-xs"
                    >
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase shrink-0 mt-0.5 ${
                          entry.status === "ditolak"
                            ? "bg-amber-100 text-amber-900"
                            : "bg-slate-200/80 text-slate-600"
                        }`}
                      >
                        {entry.status}
                      </span>
                      <div className="min-w-0">
                        <p className="font-bold text-[#0F172A] truncate">
                          {entry.item.nama}{" "}
                          <span
                            title={entry.item.id}
                            className="max-w-[72px] truncate inline-block align-bottom font-normal font-mono text-slate-400"
                          >
                            (
                            {entry.item.id.length > 10
                              ? `${entry.item.id.slice(0, 8)}…`
                              : entry.item.id}
                            )
                          </span>
                        </p>
                        <p className="text-slate-500 text-[11px] leading-snug">
                          {entry.alasan}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 3A. VALID OUTFIT RECOMMENDATIONS (UP TO 3 RANKED CARDS) */}
      {hasilSolver && hasilSolver.solusi.length > 0 && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-[#0F172A]">
                Top {hasilSolver.solusi.length} Rekomendasi Outfit Terbaik
              </h2>
              <p className="text-xs text-slate-500">
                Rumus Skor Proposal:{" "}
                <code className="px-1.5 py-0.5 rounded bg-white border border-[#E2E8F0] text-[#0F5132] font-semibold">
                  S = round(100 × (0.30C + 0.25D + 0.20W + 0.15P + 0.10R))
                </code>
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#ECFDF5] border border-[#10B981]/35 text-xs font-bold text-[#0F5132] self-start sm:self-auto">
              <ShieldCheck className="w-4 h-4 text-[#10B981]" />
              100% Koleksi Lemari Pribadi • Rp0 Belanja
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
            {hasilSolver.solusi.map((kandidat, idx) => {
              const peringkat = idx + 1;
              const isTopPick = peringkat === 1;
              const isChosenDirectly =
                confirmedOutfitKey === kandidat.key ||
                (selectedOutfit?.mode === "pakai-langsung" &&
                  selectedOutfit.peringkat === peringkat &&
                  selectedOutfit.promptAsli === submittedPrompt);

              const scoreRows = [
                {
                  kode: "C",
                  label: "Harmoni Warna",
                  bobot: `${Math.round(BOBOT_SKOR.C * 100)}%`,
                  nilai: kandidat.subSkor.C,
                },
                {
                  kode: "D",
                  label: "Formalitas Acara",
                  bobot: `${Math.round(BOBOT_SKOR.D * 100)}%`,
                  nilai: kandidat.subSkor.D,
                },
                {
                  kode: "W",
                  label: "Kesesuaian Cuaca",
                  bobot: `${Math.round(BOBOT_SKOR.W * 100)}%`,
                  nilai: kandidat.subSkor.W,
                },
                {
                  kode: "P",
                  label: "Preferensi Gaya",
                  bobot: `${Math.round(BOBOT_SKOR.P * 100)}%`,
                  nilai: kandidat.subSkor.P,
                },
              ];

              return (
                <article
                  key={kandidat.key}
                  className={`h-full flex flex-col rounded-3xl bg-[#FFFFFF] border transition-all overflow-hidden ${
                    isTopPick
                      ? "border-[#F59E0B] shadow-md ring-1 ring-[#F59E0B]/25"
                      : "border-[#E2E8F0] shadow-[0_1px_3px_rgba(15,23,42,0.03)]"
                  }`}
                >
                  {/* Card Rank & Total Score S Header */}
                  <div
                    className={`px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between gap-3 ${
                      isTopPick ? "bg-[#F59E0B]/8" : "bg-[#F8FAFC]"
                    }`}
                  >
                    <div className="space-y-0.5 min-w-0">
                      {isTopPick ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F59E0B] text-white text-xs font-bold shadow-2xs">
                          <Award className="w-3.5 h-3.5" />
                          #1 Rekomendasi Utama
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-white border border-[#E2E8F0] text-slate-700 text-xs font-bold">
                          #{peringkat} Alternatif Terkurasi
                        </span>
                      )}
                      <p className="text-[11px] font-medium text-slate-500 pt-1">
                        Rata-rata Formalitas:{" "}
                        <strong className="text-[#0F172A]">
                          {kandidat.rataFormalitas.toFixed(1)}/5
                        </strong>
                      </p>
                    </div>

                    {/* Total Score S Badge */}
                    <div className="text-right shrink-0">
                      <div className="inline-flex items-baseline gap-0.5 px-3 py-1.5 rounded-2xl bg-[#0F5132] text-white">
                        <span className="text-xl font-extrabold leading-none">
                          {kandidat.skor}
                        </span>
                        <span className="text-xs font-semibold text-emerald-200">
                          /100
                        </span>
                      </div>
                      <span className="block text-[10px] font-semibold text-slate-500 mt-1">
                        Skor Kecocokan S
                      </span>
                    </div>
                  </div>

                  {/* Real Studio Product Photo Composition Grid (Omitting any unmatched slots) */}
                  <div className="p-4 bg-[#F8FAFC]/70 border-b border-[#E2E8F0]">
                    <div className="grid grid-cols-2 gap-2.5">
                      {kandidat.slots
                        .filter((slot) => getGarmentPhotoUrl(slot.item) !== null)
                        .map((slot) => {
                          const item = slot.item;
                          const photoUrl = getGarmentPhotoUrl(item);
                          if (!photoUrl) return null;
                          const namaWarna = getColorNameFromHex(
                            item.warnaHex,
                            item.warnaNama
                          );
                          return (
                            <div
                              key={`${kandidat.key}-${slot.peran}-${item.id}`}
                              className="flex items-center gap-2.5 p-2.5 rounded-2xl bg-white border border-[#E2E8F0] overflow-hidden"
                            >
                              <div className="w-12 h-12 shrink-0 flex items-center justify-center bg-white rounded-xl p-1 border border-[#E2E8F0]/70">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={photoUrl}
                                  alt={item.nama}
                                  className="max-w-full max-h-full object-contain rounded-lg bg-white"
                                />
                              </div>
                              <div className="min-w-0 flex-1 overflow-hidden">
                                <div className="flex items-center justify-between gap-1 min-w-0">
                                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#0F5132] truncate">
                                    {slot.peran}
                                  </span>
                                  <span
                                    title={item.id}
                                    className="max-w-[72px] truncate inline-block align-bottom text-[10px] font-mono text-slate-400 shrink-0"
                                  >
                                    {item.id.length > 10
                                      ? `${item.id.slice(0, 8)}…`
                                      : item.id}
                                  </span>
                                </div>
                                <p
                                  title={item.nama}
                                  className="text-xs font-bold text-[#0F172A] truncate mt-0.5"
                                >
                                  {item.nama}
                                </p>
                                <div className="flex items-center gap-1 mt-0.5 text-[10px] text-slate-500 min-w-0 flex-nowrap">
                                  <span
                                    className="w-2.5 h-2.5 rounded-full border border-slate-300 shrink-0"
                                    style={{ backgroundColor: item.warnaHex }}
                                  />
                                  <span className="min-w-0 truncate">
                                    {namaWarna}
                                  </span>
                                  <span className="shrink-0 whitespace-nowrap font-semibold text-slate-600">
                                    • {item.formalitas}/5
                                  </span>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  </div>

                  {/* Card Body: Transparent Sub-Scores & Rule-Based Explanation */}
                  <div className="p-5 flex-1 flex flex-col gap-4">
                    {/* Sub-Score Breakdown (C, D, W, P, R) */}
                    <div className="p-3.5 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                          Rincian Sub-Skor (0.0 – 1.0)
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-[#ECFDF5] border border-[#10B981]/30 text-[10px] font-bold text-[#0F5132]">
                          R = 100% Milik Sendiri
                        </span>
                      </div>

                      <div className="space-y-1.5 pt-1">
                        {scoreRows.map((row) => (
                          <div
                            key={row.kode}
                            className="grid grid-cols-12 items-center gap-2 text-xs"
                          >
                            <span className="col-span-6 font-medium text-slate-600 truncate">
                              <strong className="text-[#0F172A]">
                                {row.kode}
                              </strong>{" "}
                              {row.label}{" "}
                              <span className="text-[10px] text-slate-400">
                                ({row.bobot})
                              </span>
                            </span>
                            <div className="col-span-4 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#10B981]"
                                style={{
                                  width: `${Math.round(row.nilai * 100)}%`,
                                }}
                              />
                            </div>
                            <span className="col-span-2 text-right font-mono text-[11px] font-bold text-[#0F172A]">
                              {row.nilai.toFixed(2)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Rule-Based AI Explanation */}
                    <div className="space-y-1.5">
                      <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Alasan Pemilihan Berbasis Aturan:
                      </span>
                      <ul className="space-y-1.5 text-xs text-slate-600 leading-relaxed">
                        {kandidat.penjelasan.map((kalimat, pIdx) => (
                          <li key={pIdx} className="flex items-start gap-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] mt-1.5 shrink-0" />
                            <span>{kalimat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Action Buttons Pinned to Card Bottom */}
                    <div className="mt-auto pt-4 border-t border-[#E2E8F0] space-y-2">
                      <button
                        type="button"
                        onClick={() => handleOpenIn3DStudio(kandidat, peringkat)}
                        className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#0F5132] hover:bg-[#0c4128] text-white text-xs sm:text-sm font-bold shadow-2xs transition-colors cursor-pointer"
                      >
                        <Layers className="w-4 h-4 text-[#10B981]" />
                        <span>Visualisasikan di 3D Studio →</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          handleUseWithoutShopping(kandidat, peringkat)
                        }
                        className={`w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                          isChosenDirectly
                            ? "bg-[#ECFDF5] border-[#10B981] text-[#0F5132]"
                            : "bg-[#F8FAFC] hover:bg-slate-100 border-[#E2E8F0] text-slate-700"
                        }`}
                      >
                        <CheckCircle2
                          className={`w-4 h-4 ${
                            isChosenDirectly
                              ? "text-[#10B981]"
                              : "text-slate-400"
                          }`}
                        />
                        <span>
                          {isChosenDirectly
                            ? "Outfit Aktif Dipilih (Tanpa Belanja)"
                            : "Gunakan Outfit Tanpa Belanja"}
                        </span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* 3B. CLARIFICATION & WARDROBE GAP SCREEN (WHEN 0 VALID COMBINATIONS) */}
      {hasilSolver &&
        hasilSolver.solusi.length === 0 &&
        hasilSolver.kegagalan && (
          <div className="bg-[#FFFFFF] rounded-3xl border-2 border-[#F59E0B]/60 p-6 sm:p-8 shadow-sm space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-start gap-4">
              <div className="w-12 h-12 rounded-2xl bg-[#F59E0B]/15 border border-[#F59E0B]/40 text-amber-800 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-6 h-6" />
              </div>

              <div className="space-y-2 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-1 rounded-full bg-[#F59E0B]/18 text-amber-950 text-xs font-bold">
                    Klarifikasi & Deteksi Celah Lemari (0 Solusi Valid)
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-xs font-semibold text-slate-600">
                    AI menolak memaksakan outfit yang salah
                  </span>
                </div>

                <h2 className="text-xl sm:text-2xl font-bold text-[#0F172A]">
                  {hasilSolver.kegagalan.judul}
                </h2>

                <div className="space-y-1.5 pt-1">
                  {hasilSolver.kegagalan.alasan.map((alasan, idx) => (
                    <p
                      key={idx}
                      className="text-sm text-slate-700 leading-relaxed flex items-start gap-2"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[#F59E0B] mt-2 shrink-0" />
                      <span>{alasan}</span>
                    </p>
                  ))}
                </div>
              </div>
            </div>

            {/* Missing Item Needs Diagnostic Cards */}
            {hasilSolver.kegagalan.kebutuhan.length > 0 && (
              <div className="p-4 sm:p-5 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#0F5132]">
                    Spesifikasi Item Pelengkap yang Dibutuhkan
                  </h3>
                  {hasilSolver.konteks.budgetMax !== null &&
                    hasilSolver.konteks.budgetMax > 0 && (
                      <span className="px-2.5 py-1 rounded-lg bg-white border border-[#E2E8F0] text-xs font-bold text-[#0F172A]">
                        Target Budget Maks:{" "}
                        {formatRupiah(hasilSolver.konteks.budgetMax)}
                      </span>
                    )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {hasilSolver.kegagalan.kebutuhan.map((keb, idx) => (
                    <div
                      key={`${keb.kategori}-${idx}`}
                      className="p-4 rounded-2xl bg-white border border-[#E2E8F0] space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2.5 py-0.5 rounded-md bg-[#0F5132]/10 text-[#0F5132] text-[11px] font-bold">
                          Kategori: {keb.kategori}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-md bg-[#F59E0B]/15 text-amber-900 text-[11px] font-bold">
                          Minimal Formalitas ≥ {keb.minFormalitas}/5
                        </span>
                      </div>
                      <p className="text-sm font-bold text-[#0F172A]">
                        {keb.namaKebutuhan}
                      </p>
                      <p className="text-xs text-slate-600">{keb.alasan}</p>
                      <p className="text-[11px] text-slate-500">
                        Rekomendasi warna serbaguna:{" "}
                        <strong className="text-slate-700">
                          {keb.warnaDisarankan.join(", ")}
                        </strong>
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 2 Clarification Action Buttons */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2 border-t border-[#E2E8F0]">
              {canRelaxFurther(hasilSolver.konteks) && (
                <button
                  type="button"
                  onClick={handleRelaxConstraints}
                  className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-2xl bg-[#F8FAFC] hover:bg-slate-100 border border-[#E2E8F0] text-sm font-bold text-[#0F172A] transition-colors cursor-pointer"
                >
                  <SlidersHorizontal className="w-4 h-4 text-[#0F5132]" />
                  <span>Longgarkan Batasan Gaya</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleGoToSmartShopping}
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl bg-[#0F5132] hover:bg-[#0c4128] text-white text-sm font-bold shadow-sm transition-colors cursor-pointer"
              >
                <ShoppingBag className="w-4 h-4 text-[#F59E0B]" />
                <span>Buka Smart Purchase Advisor →</span>
              </button>
            </div>
          </div>
        )}
    </section>
  );
}
