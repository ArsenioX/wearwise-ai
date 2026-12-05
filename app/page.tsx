"use client";

import React from "react";
import AppHeader from "@/components/AppHeader";
import DigitalWardrobeTab from "@/components/DigitalWardrobeTab";
import AIStylistTab from "@/components/AIStylistTab";
import Studio3DTab from "@/components/Studio3DTab";
import SmartShoppingTab from "@/components/SmartShoppingTab";
import { useWardrobe } from "@/context/WardrobeContext";

export default function HomePage() {
  const { activeTab } = useWardrobe();

  return (
    <div className="min-h-dvh flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      <AppHeader />

      {/* Main Content Container */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-8 md:pb-12">
        {activeTab === "lemari" && <DigitalWardrobeTab />}
        {activeTab === "stylist" && <AIStylistTab />}
        {activeTab === "studio3d" && <Studio3DTab />}
        {activeTab === "shopping" && <SmartShoppingTab />}
      </main>

      {/* Editorial Footer (Visible on Mobile & Desktop) */}
      <footer className="border-t border-[#E2E8F0] bg-[#FFFFFF] pt-4 pb-22 md:py-4">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-1 text-center sm:text-left text-xs text-slate-500">
          <span>
            <strong className="text-[#0F5132]">WearWise AI</strong> — Hackvidia Arkavidia 11.0 • AI for Daily Living
          </span>
          <span>Smarter Wardrobe, Better You</span>
        </div>
      </footer>
    </div>
  );
}
