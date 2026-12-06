"use client";

import React, { Component, useState, useMemo, useCallback, useRef } from "react";
import dynamic from "next/dynamic";
import {
  Box,
  LayoutGrid,
  Camera,
  ImageUp,
  RotateCcw,
  Sun,
  Sparkles,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  ShieldCheck,
  ArrowLeft,
  Play,
  Pause,
  SkipForward,
} from "lucide-react";
import GarmentIllustration from "@/components/GarmentIllustration";
import type {
  AvatarOutfitProps,
  AvatarPosture,
  AvatarSilhouette,
  StudioLightingMode,
} from "@/components/Avatar3DScene";
import type { ARMirrorStageProps } from "@/components/ARMirrorStage";
import type {
  FullBodyPhotoStageProps,
  FullBodyPhotoSession,
  CuratedLookVariation,
  TryOnCompareViewMode,
} from "@/components/FullBodyPhotoStage";
import {
  buildTryOnCacheKey,
  validatePoseLandmarks,
} from "@/utils/imagePreprocess";
import {
  useWardrobe,
  FORMALITY_LABELS,
  getColorNameFromHex,
  isItemWeatherCompatible,
  type GarmentCategory,
  type GarmentItem,
} from "@/context/WardrobeContext";
import { parseStylistPrompt, solveOutfits } from "@/lib/stylistEngine";
import { calculateBodyProfile } from "@/lib/bodyProfile";

const Avatar3DScene = dynamic<AvatarOutfitProps>(
  () => import("@/components/Avatar3DScene"),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-full flex flex-col items-center justify-center gap-3 bg-[#E5E7EB] text-slate-600 p-6 text-center">
        <div className="w-10 h-10 rounded-2xl bg-[#0F5132]/10 text-[#0F5132] flex items-center justify-center animate-pulse">
          <Box className="w-5 h-5" />
        </div>
        <p className="text-xs sm:text-sm font-semibold text-[#0F172A]">
          Memuat Panggung Manekin 3D...
        </p>
      </div>
    ),
  }
);

const ARMirrorStage = dynamic<ARMirrorStageProps>(
  () => import("@/components/ARMirrorStage"),
  {
    ssr: false,
    loading: () => (
      <div className="h-[460px] sm:h-[540px] w-full flex flex-col items-center justify-center gap-3 bg-[#F8FAFC] text-slate-600 p-6 text-center">
        <div className="w-10 h-10 rounded-2xl bg-[#0F5132]/10 text-[#0F5132] flex items-center justify-center animate-pulse">
          <Camera className="w-5 h-5" />
        </div>
        <p className="text-xs sm:text-sm font-semibold text-[#0F172A]">
          Menyiapkan Modul AR Mirror...
        </p>
      </div>
    ),
  }
);

const FullBodyPhotoStage = dynamic<FullBodyPhotoStageProps>(
  () => import("@/components/FullBodyPhotoStage"),
  {
    ssr: false,
    loading: () => (
      <div className="h-[460px] flex flex-col items-center justify-center gap-3 bg-[#F8FAFC] text-slate-600 p-6 text-center">
        <div className="w-10 h-10 rounded-2xl bg-[#0F5132]/10 text-[#0F5132] flex items-center justify-center animate-pulse">
          <ImageUp className="w-5 h-5" />
        </div>
        <p className="text-xs sm:text-sm font-semibold text-[#0F172A]">
          Menyiapkan Studio Foto Full-Body...
        </p>
      </div>
    ),
  }
);

interface WebGLBoundaryProps {
  onFallback2D: () => void;
  children: React.ReactNode;
}

interface WebGLBoundaryState {
  hasError: boolean;
}

class WebGLErrorBoundary extends Component<
  WebGLBoundaryProps,
  WebGLBoundaryState
> {
  constructor(props: WebGLBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): WebGLBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="w-full h-full flex flex-col items-center justify-center gap-3 p-6 text-center bg-[#F8FAFC]">
          <p className="text-sm font-bold text-[#0F172A]">
            Perangkat ini membatasi akselerasi WebGL 3D
          </p>
          <p className="text-xs text-slate-600 max-w-xs">
            Silakan gunakan mode Kolase 2D untuk memeriksa susunan vektor pakaian secara lengkap.
          </p>
          <button
            type="button"
            onClick={this.props.onFallback2D}
            className="px-4 py-2 rounded-xl bg-[#0F5132] text-white text-xs font-bold cursor-pointer"
          >
            Beralih ke Mode Kolase 2D
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const SLOT_ORDER: {
  kategori: GarmentCategory;
  wajib: boolean;
  deskripsi: string;
}[] = [
  { kategori: "Atasan", wajib: true, deskripsi: "Kemeja / Kaos Utama" },
  { kategori: "Bawahan", wajib: true, deskripsi: "Celana / Bawahan" },
  { kategori: "Outer", wajib: false, deskripsi: "Lapisan Luar (Opsional)" },
  { kategori: "Alas Kaki", wajib: false, deskripsi: "Sepatu / Sneakers" },
  { kategori: "Aksesoris", wajib: false, deskripsi: "Pelengkap (Opsional)" },
];

export default function Studio3DTab() {
  const {
    items,
    cuacaAktif,
    selectedOutfit,
    setSelectedOutfit,
    setActiveTab,
  } = useWardrobe();

  const [viewMode, setViewMode] = useState<"3d" | "2d" | "ar" | "photo">("3d");
  const [arComboCursor, setArComboCursor] = useState<number>(0);
  const [tbCm, setTbCm] = useState<number>(168);
  const [bbKg, setBbKg] = useState<number>(65);
  const [siluet, setSiluet] = useState<AvatarSilhouette>("Pria");
  const [postur, setPostur] = useState<AvatarPosture>("Proporsional");

  const bodyProfile = useMemo(
    () => calculateBodyProfile(tbCm, bbKg),
    [tbCm, bbKg]
  );

  const handleUpdateBodyProfile = useCallback(
    (nextTb: number, nextBb: number) => {
      setTbCm(nextTb);
      setBbKg(nextBb);
      setPostur(calculateBodyProfile(nextTb, nextBb).postur);
    },
    []
  );
  const [lightingMode, setLightingMode] =
    useState<StudioLightingMode>("terang");
  const [autoRotate, setAutoRotate] = useState<boolean>(false);
  const [resetTrigger, setResetTrigger] = useState<number>(0);
  const [expandedCategory, setExpandedCategory] =
    useState<GarmentCategory | null>("Atasan");
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Scoped slot overrides keyed by base outfit ID so switching outfit in AI Stylist resets overrides cleanly
  const baseKey = selectedOutfit?.id ?? "default-wardrobe-top1";
  const [overrideState, setOverrideState] = useState<{
    key: string;
    map: Partial<Record<GarmentCategory, string | null>>;
  }>({ key: baseKey, map: {} });

  const activeOverrides = useMemo(
    () => (overrideState.key === baseKey ? overrideState.map : {}),
    [overrideState, baseKey]
  );

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3000);
  }, []);

  // Persistent Full-Body Photo session & client-side Gemini Virtual Try-On cache keyed by `photo + lookId`
  const [photoSession, setPhotoSession] = useState<FullBodyPhotoSession | null>(
    null
  );
  const [geminiTryOnCache, setGeminiTryOnCache] = useState<
    Record<string, string>
  >({});
  const [cardCompareModes, setCardCompareModes] = useState<
    Record<string, TryOnCompareViewMode>
  >({});
  const [loadingTryOnMap, setLoadingTryOnMap] = useState<
    Record<string, boolean>
  >({});
  const [tryOnErrorMap, setTryOnErrorMap] = useState<Record<string, string>>(
    {}
  );
  const inFlightTryOnKeysRef = useRef<Set<string>>(new Set());

  const handleChangeCardCompareMode = useCallback(
    (cacheKey: string, mode: TryOnCompareViewMode) => {
      setCardCompareModes((prev) => ({
        ...prev,
        [cacheKey]: mode,
      }));
    },
    []
  );

  const handleRenderGeminiLook = useCallback(
    async (look: CuratedLookVariation) => {
      if (!photoSession) {
        showToast("Silakan unggah foto full-body terlebih dahulu.");
        return;
      }

      const cacheKey = buildTryOnCacheKey(
        photoSession.preprocessed.photoKey,
        look.id
      );

      // Client Cache hit: switch immediately to cached AI image without re-calling API
      if (geminiTryOnCache[cacheKey]) {
        setCardCompareModes((prev) => ({ ...prev, [cacheKey]: "ai" }));
        setTryOnErrorMap((prev) => {
          if (!prev[cacheKey]) return prev;
          const next = { ...prev };
          delete next[cacheKey];
          return next;
        });
        return;
      }

      // Duplicate in-flight guard
      if (inFlightTryOnKeysRef.current.has(cacheKey)) {
        return;
      }

      // Pose Validation before calling Gemini API
      const poseCheck = validatePoseLandmarks(photoSession.rawPoseLandmarks);
      if (!poseCheck.isValid) {
        const warningText =
          poseCheck.warningMessage ??
          "Pose tubuh manusia tidak terdeteksi pada foto ini. Unggah foto seseorang berdiri menghadap depan dengan jelas.";
        setTryOnErrorMap((prev) => ({
          ...prev,
          [cacheKey]: warningText,
        }));
        showToast("Pose manusia belum terdeteksi — silakan unggah foto tubuh berdiri yang jelas.");
        return;
      }

      const wornItems = [
        look.atasan,
        look.bawahan,
        look.outer,
        look.alasKaki,
        look.aksesoris,
      ].filter((g): g is GarmentItem => Boolean(g));

      const formattedPayloadItems = wornItems.map((item) => ({
        category: item.kategori,
        name: item.nama,
        color: getColorNameFromHex(item.warnaHex, item.warnaNama),
        hex: item.warnaHex,
        pattern: item.motif,
      }));

      inFlightTryOnKeysRef.current.add(cacheKey);
      setLoadingTryOnMap((prev) => ({ ...prev, [cacheKey]: true }));
      setTryOnErrorMap((prev) => {
        if (!prev[cacheKey]) return prev;
        const next = { ...prev };
        delete next[cacheKey];
        return next;
      });

      try {
        const response = await fetch("/api/gemini-tryon", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            imageBase64: photoSession.preprocessed.imageBase64,
            mimeType: photoSession.preprocessed.mimeType,
            items: formattedPayloadItems,
            bodyProfile: {
              tb: bodyProfile.tbCm,
              bb: bodyProfile.bbKg,
              recommendedSize: bodyProfile.size,
            },
          }),
        });

        const data = (await response.json().catch(() => ({}))) as {
          generatedImageUrl?: string;
          error?: string;
        };

        if (!response.ok || !data.generatedImageUrl) {
          throw new Error(
            data.error ||
              "Gagal menghasilkan foto realistis AI. Silakan coba kembali."
          );
        }

        const generatedUrl = data.generatedImageUrl;
        setGeminiTryOnCache((prev) => ({
          ...prev,
          [cacheKey]: generatedUrl,
        }));
        setCardCompareModes((prev) => ({
          ...prev,
          [cacheKey]: "ai",
        }));
        showToast(
          `Foto Realistis AI untuk Look #${look.peringkat} berhasil dibuat!`
        );
      } catch (err) {
        const errMsg =
          err instanceof Error
            ? err.message
            : "Terjadi kendala saat menghubungi Gemini AI.";
        setTryOnErrorMap((prev) => ({
          ...prev,
          [cacheKey]: errMsg,
        }));
      } finally {
        inFlightTryOnKeysRef.current.delete(cacheKey);
        setLoadingTryOnMap((prev) => ({ ...prev, [cacheKey]: false }));
      }
    },
    [photoSession, geminiTryOnCache, bodyProfile, showToast]
  );

  // Compute default #1 combination from wardrobe when user hasn't picked from AI Stylist yet
  const defaultBaseSlots = useMemo(() => {
    const map: Record<GarmentCategory, GarmentItem | null> = {
      Atasan: null,
      Bawahan: null,
      Outer: null,
      "Alas Kaki": null,
      Aksesoris: null,
    };

    if (selectedOutfit) {
      for (const slot of selectedOutfit.slots) {
        const liveMatch =
          items.find((i) => i.id === slot.item.id) ?? slot.item;
        map[slot.peran] = liveMatch;
      }
      return {
        slots: map,
        sumberLabel: ` Pilihan #${selectedOutfit.peringkat} AI Stylist (${selectedOutfit.acara})`,
        skorAwal: selectedOutfit.skor,
      };
    }

    const defaultCtx = parseStylistPrompt(
      "Presentasi kuliah pagi, cuaca mendung, gaya smart casual, tanpa belanja",
      cuacaAktif
    );
    const solved = solveOutfits(defaultCtx, items);
    if (solved.solusi.length > 0) {
      const top1 = solved.solusi[0];
      for (const s of top1.slots) {
        map[s.peran] = s.item;
      }
      return {
        slots: map,
        sumberLabel: "Kombinasi #1 Default Lemari Digital",
        skorAwal: top1.skor,
      };
    }

    // Fallback direct first item per category
    map.Atasan = items.find((i) => i.kategori === "Atasan") ?? null;
    map.Bawahan = items.find((i) => i.kategori === "Bawahan") ?? null;
    map["Alas Kaki"] = items.find((i) => i.kategori === "Alas Kaki") ?? null;
    map.Outer =
      cuacaAktif !== "Cerah"
        ? items.find((i) => i.kategori === "Outer") ?? null
        : null;
    map.Aksesoris =
      cuacaAktif === "Cerah"
        ? items.find((i) => i.kategori === "Aksesoris") ?? null
        : null;

    return {
      slots: map,
      sumberLabel: "Susunan Dasar Lemari Digital",
      skorAwal: null,
    };
  }, [selectedOutfit, items, cuacaAktif]);

  // Final resolved slots combining base outfit + live user swaps
  const activeSlots: Record<GarmentCategory, GarmentItem | null> =
    useMemo(() => {
      const resolved = { ...defaultBaseSlots.slots };
      for (const { kategori } of SLOT_ORDER) {
        if (Object.prototype.hasOwnProperty.call(activeOverrides, kategori)) {
          const overrideId = activeOverrides[kategori];
          if (overrideId === null) {
            resolved[kategori] = null;
          } else if (typeof overrideId === "string") {
            resolved[kategori] =
              items.find((i) => i.id === overrideId) ?? resolved[kategori];
          }
        }
      }
      return resolved;
    }, [defaultBaseSlots.slots, activeOverrides, items]);

  const equippedList = useMemo(
    () =>
      SLOT_ORDER.map((s) => ({
        peran: s.kategori,
        item: activeSlots[s.kategori],
      })).filter((entry): entry is { peran: GarmentCategory; item: GarmentItem } =>
        Boolean(entry.item)
      ),
    [activeSlots]
  );

  const rataFormalitas = useMemo(() => {
    const core = equippedList.filter((e) => e.peran !== "Aksesoris");
    if (core.length === 0) return 0;
    return (
      core.reduce((sum, e) => sum + e.item.formalitas, 0) / core.length
    );
  }, [equippedList]);

  const hasCustomChanges = Object.keys(activeOverrides).length > 0;

  // Build a deck of valid outfit combinations from the wardrobe for AR gesture cycling
  const arOutfitDeck = useMemo(() => {
    const deck: {
      judul: string;
      skor: number;
      slots: Partial<Record<GarmentCategory, string | null>>;
    }[] = [];
    const seenKeys = new Set<string>();

    if (selectedOutfit) {
      const map: Partial<Record<GarmentCategory, string | null>> = {
        Atasan: null,
        Bawahan: null,
        Outer: null,
        "Alas Kaki": null,
        Aksesoris: null,
      };
      for (const s of selectedOutfit.slots) {
        map[s.peran] = s.item.id;
      }
      const sig = `${map.Atasan}|${map.Bawahan}|${map.Outer}`;
      seenKeys.add(sig);
      deck.push({
        judul: `${selectedOutfit.acara} (#${selectedOutfit.peringkat})`,
        skor: selectedOutfit.skor,
        slots: map,
      });
    }

    const prompts = [
      {
        label: "Smart Casual Kuliah",
        text: "Presentasi kuliah pagi, cuaca mendung, gaya smart casual, tanpa belanja",
      },
      {
        label: "Kasual Streetwear Cerah",
        text: "Hangout santai siang terik, gaya kasual streetwear",
      },
      {
        label: "Gaya Harian Hujan",
        text: "Kuliah pagi cuaca hujan, gaya kasual",
      },
    ];

    for (const p of prompts) {
      const ctx = parseStylistPrompt(p.text, cuacaAktif);
      const res = solveOutfits(ctx, items);
      for (const sol of res.solusi) {
        const sig = `${sol.atasan.id}|${sol.bawahan.id}|${sol.outer?.id ?? null}`;
        if (seenKeys.has(sig)) continue;
        seenKeys.add(sig);
        deck.push({
          judul: p.label,
          skor: sol.skor,
          slots: {
            Atasan: sol.atasan.id,
            Bawahan: sol.bawahan.id,
            Outer: sol.outer?.id ?? null,
            "Alas Kaki": sol.alasKaki?.id ?? null,
            Aksesoris: sol.aksesoris?.id ?? null,
          },
        });
      }
    }

    return deck;
  }, [selectedOutfit, items, cuacaAktif]);

  const activeArEntry =
    arOutfitDeck.length > 0
      ? arOutfitDeck[arComboCursor % arOutfitDeck.length]
      : null;

  const handleCycleNextOutfit = useCallback(() => {
    if (arOutfitDeck.length === 0) return;
    setArComboCursor((prev) => {
      const nextIdx = (prev + 1) % arOutfitDeck.length;
      const chosen = arOutfitDeck[nextIdx];
      setOverrideState({
        key: baseKey,
        map: { ...chosen.slots },
      });
      return nextIdx;
    });
  }, [arOutfitDeck, baseKey]);

  const handleApplyFullBodyLook = useCallback(
    (lookSlots: Partial<Record<GarmentCategory, string | null>>) => {
      setOverrideState({
        key: baseKey,
        map: { ...lookSlots },
      });
      setToastMsg("Look terpilih diterapkan ke slot Studio!");
      setTimeout(() => setToastMsg(null), 3000);
    },
    [baseKey]
  );

  const handleSwapSlot = (
    kategori: GarmentCategory,
    itemId: string | null
  ) => {
    setOverrideState((prev) => {
      const currentMap = prev.key === baseKey ? prev.map : {};
      return {
        key: baseKey,
        map: {
          ...currentMap,
          [kategori]: itemId,
        },
      };
    });
  };

  const handleResetOverrides = () => {
    setOverrideState({ key: baseKey, map: {} });
    showToast("Susunan pakaian dikembalikan ke kombinasi awal.");
  };

  const handleLockCustomOutfit = () => {
    setSelectedOutfit({
      id: `studio-custom-${equippedList.map((e) => e.item.id).join("-")}`,
      peringkat: selectedOutfit?.peringkat ?? 1,
      skor: selectedOutfit?.skor ?? 90,
      subSkor: selectedOutfit?.subSkor ?? {
        C: 0.9,
        D: 0.9,
        W: 0.9,
        P: 0.9,
        R: 1,
      },
      slots: equippedList,
      rataFormalitas: Math.round(rataFormalitas * 100) / 100,
      acara: selectedOutfit?.acara ?? "Padu Padan Kustom 3D Studio",
      gaya: selectedOutfit?.gaya ?? "Kustom",
      cuacaTarget: cuacaAktif,
      penjelasan: [
        "Disusun dan diverifikasi secara visual melalui manekin 3D Studio.",
      ],
      mode: "pakai-langsung",
      promptAsli: selectedOutfit?.promptAsli ?? "Kustomisasi 3D Studio",
      createdAt: new Date().toISOString(),
    });
    setOverrideState({
      key: `studio-custom-${equippedList.map((e) => e.item.id).join("-")}`,
      map: {},
    });
    showToast("Kombinasi outfit kustom berhasil dikunci sebagai pilihan aktif!");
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

      {/* Studio Header Card */}
      <div className="bg-[#FFFFFF] rounded-3xl border border-[#E2E8F0] p-5 sm:p-7 shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#0F5132]/10 text-[#0F5132] text-xs font-bold">
                <Box className="w-3.5 h-3.5 text-[#10B981]" />
                3D Virtual Fitting & Traceable Collage
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-xs font-semibold text-slate-600">
                Sumber: {defaultBaseSlots.sumberLabel}
              </span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
              Studio Visualisasi Proporsi & Warna
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Putar avatar 360° untuk memeriksa keserasian warna dan lapisan pakaian, beralih ke{" "}
              <strong className="text-[#0F172A]">Kolase 2D</strong> sebagai bukti keterlacakan item asli, atau ganti slot pakaian secara langsung di panel kanan.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab("stylist")}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#F8FAFC] hover:bg-slate-100 border border-[#E2E8F0] text-xs sm:text-sm font-semibold text-slate-700 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Kembali ke AI Stylist</span>
            </button>

            {hasCustomChanges && (
              <button
                type="button"
                onClick={handleLockCustomOutfit}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0F5132] hover:bg-[#0c4128] text-white text-xs sm:text-sm font-bold shadow-xs transition-colors cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4 text-[#10B981]" />
                <span>Simpan Kombinasi Ini</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* MAIN STUDIO WORKSPACE: LEFT VIEWER (3D / 2D) + RIGHT LIVE SLOT SWAPPER */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN: 3D CANVAS / 2D COLLAGE STAGE */}
        <div className="lg:col-span-7 bg-[#FFFFFF] rounded-3xl border border-[#E2E8F0] overflow-hidden shadow-[0_1px_3px_rgba(15,23,42,0.03)] flex flex-col">
          {/* Top Stage Control Bar */}
          <div className="px-4 sm:px-5 py-3.5 border-b border-[#E2E8F0] bg-[#FFFFFF] flex flex-wrap items-center justify-between gap-3">
            {/* Switch Mode: Avatar 3D vs Kolase 2D vs AR Mirror */}
            <div className="inline-flex flex-wrap items-center p-1 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] gap-0.5">
              <button
                type="button"
                onClick={() => setViewMode("3d")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  viewMode === "3d"
                    ? "bg-[#0F5132] text-white shadow-2xs"
                    : "text-slate-600 hover:text-[#0F172A]"
                }`}
              >
                <Box className="w-3.5 h-3.5" />
                <span>Avatar 3D</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("2d")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  viewMode === "2d"
                    ? "bg-[#0F5132] text-white shadow-2xs"
                    : "text-slate-600 hover:text-[#0F172A]"
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Kolase 2D</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("ar")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  viewMode === "ar"
                    ? "bg-[#0F5132] text-white shadow-2xs"
                    : "text-slate-600 hover:text-[#0F172A]"
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                <span>AR Mirror (Kamera)</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("photo")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  viewMode === "photo"
                    ? "bg-[#0F5132] text-white shadow-2xs"
                    : "text-slate-600 hover:text-[#0F172A]"
                }`}
              >
                <ImageUp className="w-3.5 h-3.5" />
                <span>Unggah Foto Full-Body</span>
              </button>
            </div>

            {/* Mode-Specific Right Controls */}
            {viewMode === "3d" ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAutoRotate((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                    autoRotate
                      ? "bg-[#ECFDF5] border-[#10B981] text-[#0F5132]"
                      : "bg-[#F8FAFC] border-[#E2E8F0] text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {autoRotate ? (
                    <Pause className="w-3.5 h-3.5" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                  <span>Putar 360°</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setLightingMode((prev) =>
                      prev === "terang" ? "hangat" : "terang"
                    )
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                    lightingMode === "hangat"
                      ? "bg-[#F59E0B]/15 border-[#F59E0B]/40 text-amber-950"
                      : "bg-[#F8FAFC] border-[#E2E8F0] text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <Sun
                    className={`w-3.5 h-3.5 ${
                      lightingMode === "hangat"
                        ? "text-[#F59E0B]"
                        : "text-slate-500"
                    }`}
                  />
                  <span>
                    {lightingMode === "hangat"
                      ? "Cahaya Hangat"
                      : "Cahaya Studio"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setResetTrigger((c) => c + 1)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F8FAFC] hover:bg-slate-100 border border-[#E2E8F0] text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Kamera</span>
                </button>
              </div>
            ) : viewMode === "ar" ? (
              <button
                type="button"
                onClick={handleCycleNextOutfit}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#ECFDF5] hover:bg-[#10B981]/20 border border-[#10B981]/40 text-xs font-bold text-[#0F5132] transition-colors cursor-pointer"
              >
                <SkipForward className="w-3.5 h-3.5" />
                <span>Ganti Outfit Berikutnya</span>
              </button>
            ) : viewMode === "photo" ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#ECFDF5] border border-[#10B981]/30 text-[11px] font-bold text-[#0F5132]">
                <Sparkles className="w-3.5 h-3.5 text-[#10B981]" />
                MediaPipe 5-Look + Gemini AI
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#ECFDF5] border border-[#10B981]/30 text-[11px] font-bold text-[#0F5132]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#10B981]" />
                Mode Bukti Keterlacakan Item
              </span>
            )}
          </div>

          {/* Silhouette & Posture Generic Proportion Controls (3D Mode) */}
          {viewMode === "3d" && (
            <div className="px-4 sm:px-5 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                {/* Siluet Selector */}
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Siluet:
                  </span>
                  <div className="inline-flex items-center p-0.5 rounded-xl bg-white border border-[#E2E8F0]">
                    {(["Pria", "Wanita"] as AvatarSilhouette[]).map((opsi) => {
                      const active = siluet === opsi;
                      return (
                        <button
                          key={opsi}
                          type="button"
                          onClick={() => setSiluet(opsi)}
                          className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                            active
                              ? "bg-[#0F5132] text-white shadow-2xs"
                              : "text-slate-600 hover:text-[#0F172A]"
                          }`}
                        >
                          {opsi}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Postur Selector */}
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Postur:
                  </span>
                  <div className="inline-flex items-center p-0.5 rounded-xl bg-white border border-[#E2E8F0]">
                    {(
                      ["Ramping", "Proporsional", "Berisi"] as AvatarPosture[]
                    ).map((opsi) => {
                      const active = postur === opsi;
                      return (
                        <button
                          key={opsi}
                          type="button"
                          onClick={() => setPostur(opsi)}
                          className={`px-2.5 sm:px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                            active
                              ? "bg-[#0F5132] text-white shadow-2xs"
                              : "text-slate-600 hover:text-[#0F172A]"
                          }`}
                        >
                          {opsi}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-slate-500 leading-snug">
                  Visualisasi proporsi generik untuk padu padan warna &amp; siluet (bukan pemindaian ukuran tubuh)
                </p>
                <span className="px-2.5 py-0.5 rounded-full bg-white border border-[#E2E8F0] text-[10px] font-bold text-[#0F5132]">
                  {bodyProfile.tbCm}cm / {bodyProfile.bbKg}kg • Size{" "}
                  {bodyProfile.size}
                </span>
              </div>
            </div>
          )}

          {/* Stage Viewport */}
          {viewMode === "3d" ? (
            <div className="relative h-[460px] sm:h-[540px] w-full bg-[#E5E7EB]">
              <WebGLErrorBoundary onFallback2D={() => setViewMode("2d")}>
                <Avatar3DScene
                  atasan={activeSlots.Atasan}
                  bawahan={activeSlots.Bawahan}
                  outer={activeSlots.Outer}
                  alasKaki={activeSlots["Alas Kaki"]}
                  aksesoris={activeSlots.Aksesoris}
                  siluet={siluet}
                  postur={postur}
                  customWidthScale={bodyProfile.widthScale}
                  customLengthScale={bodyProfile.lengthScale}
                  lightingMode={lightingMode}
                  autoRotate={autoRotate}
                  resetTrigger={resetTrigger}
                />
              </WebGLErrorBoundary>

              {/* Floating Bottom Gesture Hint */}
              <div className="pointer-events-none absolute bottom-3 inset-x-3 flex items-center justify-between gap-2">
                <span className="px-3 py-1.5 rounded-full bg-white/90 backdrop-blur-xs border border-[#E2E8F0] text-[11px] font-medium text-slate-600 shadow-2xs">
                  Geser untuk putar 360° • Gulir/cubit untuk zoom
                </span>
                <span className="px-3 py-1.5 rounded-full bg-[#0F5132]/90 text-white text-[11px] font-bold shadow-2xs">
                  Size {bodyProfile.size} • Formalitas {rataFormalitas.toFixed(1)}/5
                </span>
              </div>
            </div>
          ) : viewMode === "ar" ? (
            <ARMirrorStage
              atasan={activeSlots.Atasan}
              outer={activeSlots.Outer}
              bawahan={activeSlots.Bawahan}
              alasKaki={activeSlots["Alas Kaki"]}
              aksesoris={activeSlots.Aksesoris}
              tbCm={tbCm}
              bbKg={bbKg}
              onUpdateBodyProfile={handleUpdateBodyProfile}
              outfitTitle={
                activeArEntry?.judul ??
                selectedOutfit?.acara ??
                "Padu Padan Lemari Digital"
              }
              outfitScore={
                activeArEntry?.skor ??
                selectedOutfit?.skor ??
                defaultBaseSlots.skorAwal ??
                90
              }
              outfitIndexLabel={
                arOutfitDeck.length > 0
                  ? `Kombinasi #${(arComboCursor % arOutfitDeck.length) + 1}/${
                      arOutfitDeck.length
                    }`
                  : "Outfit Aktif"
              }
              onCycleNextOutfit={handleCycleNextOutfit}
              onFallback3D={() => setViewMode("3d")}
              onFallback2D={() => setViewMode("2d")}
            />
          ) : viewMode === "photo" ? (
            <FullBodyPhotoStage
              items={items}
              cuacaAktif={cuacaAktif}
              tbCm={tbCm}
              bbKg={bbKg}
              recommendedSize={bodyProfile.size}
              onUpdateBodyProfile={handleUpdateBodyProfile}
              onApplyLook={handleApplyFullBodyLook}
              photoSession={photoSession}
              onPhotoSessionChange={setPhotoSession}
              geminiTryOnCache={geminiTryOnCache}
              cardCompareModes={cardCompareModes}
              onChangeCardCompareMode={handleChangeCardCompareMode}
              loadingTryOnMap={loadingTryOnMap}
              tryOnErrorMap={tryOnErrorMap}
              onRenderGeminiLook={handleRenderGeminiLook}
            />
          ) : (
            /* FALLBACK WAJIB: MODE KOLASE 2D (TRACEABLE GARMENT CARDS) */
            <div className="p-5 sm:p-6 bg-[#F8FAFC] min-h-[460px] flex flex-col justify-between gap-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3.5">
                {equippedList.map(({ peran, item }) => {
                  const colorName = getColorNameFromHex(
                    item.warnaHex,
                    item.warnaNama
                  );
                  const cocokCuaca = isItemWeatherCompatible(item, cuacaAktif);

                  return (
                    <div
                      key={`collage-${peran}-${item.id}`}
                      className="bg-white rounded-2xl border border-[#E2E8F0] p-4 flex flex-col justify-between gap-3 shadow-2xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2 py-0.5 rounded-md bg-[#0F5132]/10 text-[#0F5132] text-[10px] font-bold uppercase">
                          {peran}
                        </span>
                        <span
                          title={item.id}
                          className="max-w-[4.8rem] truncate text-[10px] font-mono text-slate-400"
                        >
                          {item.id.slice(0, 8)}
                        </span>
                      </div>

                      <div className="h-28 flex items-center justify-center bg-[#F8FAFC] rounded-xl p-2 border border-[#E2E8F0]/70">
                        {item.fotoUrl && item.gunakanFotoAsli ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={item.fotoUrl}
                            alt={item.nama}
                            className="max-w-full max-h-full object-contain rounded-lg"
                          />
                        ) : (
                          <GarmentIllustration
                            kategori={item.kategori}
                            warnaHex={item.warnaHex}
                            motif={item.motif}
                            nama={item.nama}
                          />
                        )}
                      </div>

                      <div className="space-y-1">
                        <p
                          title={item.nama}
                          className="text-xs sm:text-sm font-bold text-[#0F172A] truncate"
                        >
                          {item.nama}
                        </p>
                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                          <span className="inline-flex items-center gap-1.5 truncate">
                            <span
                              className="w-2.5 h-2.5 rounded-full border border-slate-300 shrink-0"
                              style={{ backgroundColor: item.warnaHex }}
                            />
                            <span className="truncate">{colorName}</span>
                          </span>
                          <span className="font-semibold text-[#0F172A] shrink-0">
                            {item.formalitas}/5
                          </span>
                        </div>
                        <span
                          className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                            cocokCuaca
                              ? "bg-[#ECFDF5] text-[#0F5132]"
                              : "bg-amber-50 text-amber-800"
                          }`}
                        >
                          {cocokCuaca
                            ? `• Cocok ${cuacaAktif}`
                            : `• Kurang Pas (${cuacaAktif})`}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="p-3.5 rounded-2xl bg-white border border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600">
                <span>
                  Kolase 2D menampilkan{" "}
                  <strong className="text-[#0F172A]">
                    {equippedList.length} item terverifikasi
                  </strong>{" "}
                  langsung dari basis data Lemari Digital Anda.
                </span>
                <button
                  type="button"
                  onClick={() => setViewMode("3d")}
                  className="text-xs font-bold text-[#0F5132] hover:underline shrink-0 cursor-pointer"
                >
                  Tampilkan Kembali di Avatar 3D →
                </button>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: REAL-TIME GARMENT SLOT SWAPPER PANEL */}
        <div className="lg:col-span-5 bg-[#FFFFFF] rounded-3xl border border-[#E2E8F0] p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E2E8F0]">
            <div>
              <h2 className="text-base font-bold text-[#0F172A] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#10B981]" />
                <span>Panel Ganti Item Langsung</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Klik slot di bawah untuk mengganti pakaian pada avatar secara real-time.
              </p>
            </div>

            {hasCustomChanges && (
              <button
                type="button"
                onClick={handleResetOverrides}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#F8FAFC] hover:bg-slate-100 border border-[#E2E8F0] text-xs font-semibold text-slate-600 shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            )}
          </div>

          {/* 5 Interactive Outfit Slots */}
          <div className="space-y-2.5">
            {SLOT_ORDER.map(({ kategori, wajib, deskripsi }) => {
              const currentItem = activeSlots[kategori];
              const categoryOptions = items.filter(
                (i) => i.kategori === kategori
              );
              const isExpanded = expandedCategory === kategori;

              return (
                <div
                  key={kategori}
                  className={`rounded-2xl border transition-all overflow-hidden ${
                    isExpanded
                      ? "border-[#0F5132] bg-[#F8FAFC]/60"
                      : "border-[#E2E8F0] bg-white"
                  }`}
                >
                  {/* Slot Header Row */}
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedCategory((prev) =>
                        prev === kategori ? null : kategori
                      )
                    }
                    className="w-full p-3.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-[#F8FAFC] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-12 h-12 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] p-1.5 flex items-center justify-center shrink-0">
                        {currentItem ? (
                          currentItem.fotoUrl && currentItem.gunakanFotoAsli ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={currentItem.fotoUrl}
                              alt={currentItem.nama}
                              className="max-w-full max-h-full object-contain rounded-lg"
                            />
                          ) : (
                            <GarmentIllustration
                              kategori={currentItem.kategori}
                              warnaHex={currentItem.warnaHex}
                              motif={currentItem.motif}
                              nama={currentItem.nama}
                            />
                          )
                        ) : (
                          <span className="text-[10px] font-semibold text-slate-400 text-center leading-tight">
                            Kosong
                          </span>
                        )}
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-[#0F5132]">
                            {kategori}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            ({categoryOptions.length} di lemari)
                          </span>
                        </div>
                        <p className="text-sm font-bold text-[#0F172A] truncate">
                          {currentItem
                            ? currentItem.nama
                            : `Tidak Memakai ${kategori}`}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {currentItem
                            ? `${
                                FORMALITY_LABELS[currentItem.formalitas]
                              } (${currentItem.formalitas}/5) • ${
                                currentItem.motif
                              }`
                            : deskripsi}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 text-slate-400">
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4 text-[#0F5132]" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </div>
                  </button>

                  {/* Expanded Wardrobe Picker for This Slot */}
                  {isExpanded && (
                    <div className="px-3.5 pb-3.5 pt-2 border-t border-[#E2E8F0] bg-white space-y-2">
                      {!wajib && (
                        <button
                          type="button"
                          onClick={() => handleSwapSlot(kategori, null)}
                          className={`w-full py-2 px-3 rounded-xl border text-xs font-semibold text-left flex items-center justify-between cursor-pointer transition-colors ${
                            currentItem === null
                              ? "bg-[#0F5132] text-white border-[#0F5132]"
                              : "bg-[#F8FAFC] text-slate-600 border-[#E2E8F0] hover:bg-slate-100"
                          }`}
                        >
                          <span>Tanpa {kategori} (Lepas Lapisan)</span>
                          {currentItem === null && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981]" />
                          )}
                        </button>
                      )}

                      {categoryOptions.length === 0 ? (
                        <p className="text-xs text-slate-500 py-2 text-center">
                          Belum ada item {kategori} di Lemari Digital.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {categoryOptions.map((opt) => {
                            const isEquipped = currentItem?.id === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => handleSwapSlot(kategori, opt.id)}
                                className={`flex items-center gap-2.5 p-2 rounded-xl border text-left transition-all cursor-pointer ${
                                  isEquipped
                                    ? "bg-[#ECFDF5] border-[#10B981] ring-1 ring-[#10B981]/30"
                                    : "bg-[#F8FAFC] hover:bg-white border-[#E2E8F0]"
                                }`}
                              >
                                <div className="w-10 h-10 rounded-lg bg-white border border-[#E2E8F0] p-1 shrink-0 flex items-center justify-center">
                                  <GarmentIllustration
                                    kategori={opt.kategori}
                                    warnaHex={opt.warnaHex}
                                    motif={opt.motif}
                                    nama={opt.nama}
                                  />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-bold text-[#0F172A] truncate">
                                    {opt.nama}
                                  </p>
                                  <div className="flex items-center gap-1.5 text-[10px] text-slate-500 mt-0.5">
                                    <span
                                      className="w-2.5 h-2.5 rounded-full border border-slate-300 shrink-0"
                                      style={{ backgroundColor: opt.warnaHex }}
                                    />
                                    <span>Formalitas {opt.formalitas}/5</span>
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
