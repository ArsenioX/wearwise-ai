"use client";

import React, { useState, useRef, useEffect } from "react";
import {
  Shirt,
  Sparkles,
  Layers,
  ShoppingBag,
  Sun,
  Cloud,
  CloudRain,
  Snowflake,
  ChevronDown,
  Check,
} from "lucide-react";
import {
  useWardrobe,
  WEATHER_OPTIONS,
  type ActiveTab,
  type WeatherCondition,
} from "@/context/WardrobeContext";

const NAV_ITEMS: {
  id: ActiveTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "lemari", label: "Lemari Digital", icon: Shirt },
  { id: "stylist", label: "AI Stylist", icon: Sparkles },
  { id: "studio3d", label: "3D Studio", icon: Layers },
  { id: "shopping", label: "Purchase Advisor", icon: ShoppingBag },
];

export function WeatherIcon({
  condition,
  className = "w-4 h-4",
}: {
  condition: WeatherCondition;
  className?: string;
}) {
  switch (condition) {
    case "Cerah":
      return <Sun className={`${className} text-[#F59E0B]`} />;
    case "Mendung":
      return <Cloud className={`${className} text-slate-500`} />;
    case "Hujan":
      return <CloudRain className={`${className} text-sky-600`} />;
    case "Ruangan Ber-AC":
      return <Snowflake className={`${className} text-[#10B981]`} />;
  }
}

export default function AppHeader() {
  const {
    currentWeather,
    setCurrentWeatherById,
    activeTab,
    setActiveTab,
  } = useWardrobe();

  const [weatherOpen, setWeatherOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setWeatherOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  return (
    <>
      {/* Top Sticky Editorial Header */}
      <header className="sticky top-0 z-30 bg-[#FFFFFF]/95 backdrop-blur-md border-b border-[#E2E8F0]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16 sm:h-20 gap-3">
            {/* Brand Identity Left */}
            <button
              type="button"
              onClick={() => setActiveTab("lemari")}
              className="flex items-center gap-3 text-left group focus:outline-none"
            >
              <div className="relative w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-[#0F5132] flex items-center justify-center shadow-sm group-hover:bg-[#0c4128] transition-colors shrink-0">
                <Shirt className="w-5 h-5 sm:w-6 sm:h-6 text-[#F8FAFC]" />
                <span
                  className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-[#F59E0B] ring-2 ring-white"
                  aria-hidden="true"
                />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-base sm:text-lg font-bold tracking-tight text-[#0F172A] leading-none">
                    WearWise AI
                  </span>
                  <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-[#0F5132]/10 text-[#0F5132]">
                    Wardrobe-First
                  </span>
                </div>
                <p className="text-[11px] sm:text-xs font-medium text-slate-500 truncate mt-0.5">
                  Smarter Wardrobe, Better You
                </p>
              </div>
            </button>

            {/* Desktop Top Navigation Bar */}
            <nav
              aria-label="Navigasi Utama Desktop"
              className="hidden md:flex items-center gap-1 bg-[#F8FAFC] p-1 rounded-xl border border-[#E2E8F0]"
            >
              {NAV_ITEMS.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-semibold transition-all cursor-pointer ${
                      isActive
                        ? "bg-[#0F5132] text-white shadow-xs"
                        : "text-slate-600 hover:text-[#0F172A] hover:bg-white"
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 ${
                        isActive ? "text-[#10B981]" : "text-slate-400"
                      }`}
                    />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Interactive Simulated Weather Selector Right */}
            <div className="relative shrink-0" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setWeatherOpen((prev) => !prev)}
                aria-expanded={weatherOpen}
                aria-label="Pilih Cuaca Simulasi"
                className="flex items-center gap-2 px-3 sm:px-3.5 py-2 rounded-xl bg-[#F8FAFC] hover:bg-slate-100 border border-[#E2E8F0] transition-colors cursor-pointer"
              >
                <WeatherIcon
                  condition={currentWeather.id}
                  className="w-4 h-4 shrink-0"
                />
                <div className="text-left">
                  <span className="block text-[10px] uppercase tracking-wider font-semibold text-slate-400 leading-none mb-0.5 hidden sm:block">
                    Cuaca Simulasi
                  </span>
                  <span className="block text-xs sm:text-sm font-semibold text-[#0F172A] leading-tight whitespace-nowrap">
                    {currentWeather.label}
                  </span>
                </div>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                    weatherOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {weatherOpen && (
                <div className="absolute right-0 mt-2 w-72 sm:w-80 rounded-2xl bg-[#FFFFFF] border border-[#E2E8F0] shadow-xl p-2 z-50">
                  <div className="px-3 py-2 border-b border-[#E2E8F0] mb-1">
                    <p className="text-xs font-bold uppercase tracking-wider text-[#0F5132]">
                      Simulasi Konteks Cuaca
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Ubah kondisi cuaca untuk menguji kesiapan pakaian di lemari Anda.
                    </p>
                  </div>
                  <div className="space-y-1">
                    {WEATHER_OPTIONS.map((opt) => {
                      const selected = opt.id === currentWeather.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setCurrentWeatherById(opt.id);
                            setWeatherOpen(false);
                          }}
                          className={`w-full flex items-start gap-3 p-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                            selected
                              ? "bg-[#0F5132]/8 border border-[#0F5132]/25"
                              : "hover:bg-[#F8FAFC] border border-transparent"
                          }`}
                        >
                          <div className="mt-0.5 p-2 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] shrink-0">
                            <WeatherIcon
                              condition={opt.id}
                              className="w-4 h-4"
                            />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs sm:text-sm font-semibold text-[#0F172A]">
                                {opt.label}
                              </span>
                              {selected && (
                                <Check className="w-4 h-4 text-[#0F5132] shrink-0" />
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                              {opt.deskripsi}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label="Navigasi Bawah Mobile"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#FFFFFF]/95 backdrop-blur-md border-t border-[#E2E8F0] pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_rgba(15,23,42,0.05)]"
      >
        <div className="grid grid-cols-4 h-16 px-1">
          {NAV_ITEMS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex flex-col items-center justify-center gap-1 py-1.5 transition-colors cursor-pointer ${
                  isActive
                    ? "text-[#0F5132]"
                    : "text-slate-500 hover:text-[#0F172A]"
                }`}
              >
                {isActive && (
                  <span
                    className="absolute top-0 inset-x-5 h-0.5 rounded-b-full bg-[#0F5132]"
                    aria-hidden="true"
                  />
                )}
                <div
                  className={`px-3 py-1 rounded-full transition-colors ${
                    isActive ? "bg-[#0F5132]/10" : ""
                  }`}
                >
                  <Icon
                    className={`w-5 h-5 ${
                      isActive ? "text-[#0F5132]" : "text-slate-400"
                    }`}
                  />
                </div>
                <span
                  className={`text-[11px] leading-none tracking-tight ${
                    isActive ? "font-bold text-[#0F5132]" : "font-medium"
                  }`}
                >
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
