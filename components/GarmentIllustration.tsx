"use client";

import React, { useId } from "react";
import type { GarmentCategory, GarmentPattern } from "@/context/WardrobeContext";

export interface GarmentIllustrationProps {
  kategori: GarmentCategory | string;
  warnaHex: string;
  motif: GarmentPattern;
  nama?: string;
  className?: string;
}

function getLuminance(hex: string): number {
  const clean = hex.replace("#", "").trim();
  if (clean.length !== 6) return 0.5;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export default function GarmentIllustration({
  kategori,
  warnaHex,
  motif,
  nama = "",
  className = "w-full h-full",
}: GarmentIllustrationProps) {
  const rawId = useId().replace(/:/g, "");
  const lum = getLuminance(warnaHex || "#FFFFFF");
  const isLight = lum > 0.62;
  const isVeryDark = lum < 0.14;

  // Dynamic editorial strokes & seam contrast
  const outerStroke = isLight ? "#64748B" : "#0F172A";
  const seamStroke = isLight
    ? "rgba(71, 85, 105, 0.55)"
    : isVeryDark
    ? "rgba(248, 250, 252, 0.28)"
    : "rgba(255, 255, 255, 0.24)";
  const shadeFill = isLight
    ? "rgba(15, 23, 42, 0.06)"
    : "rgba(0, 0, 0, 0.22)";
  const highlightFill = isLight
    ? "rgba(255, 255, 255, 0.65)"
    : "rgba(255, 255, 255, 0.10)";
  const patternStrokePrimary = isLight
    ? "rgba(15, 23, 42, 0.20)"
    : "rgba(248, 250, 252, 0.24)";
  const patternStrokeSecondary = isLight
    ? "rgba(15, 81, 50, 0.14)"
    : "rgba(245, 158, 11, 0.18)";
  const buttonFill = isLight ? "#CBD5E1" : "#E2E8F0";

  const lowerKat = kategori.toLowerCase();
  const lowerNama = nama.toLowerCase();

  // Subtype resolution for authentic editorial silhouettes
  const isAccessory =
    lowerKat.includes("aksesoris") ||
    lowerKat.includes("kacamata") ||
    lowerNama.includes("kacamata") ||
    lowerNama.includes("topi") ||
    lowerNama.includes("baseball") ||
    lowerNama.includes("jam") ||
    lowerNama.includes("headset") ||
    lowerNama.includes("masker");
  const isShoe =
    !isAccessory &&
    (lowerKat.includes("alas kaki") ||
      lowerKat.includes("sepatu") ||
      lowerKat.includes("sneaker") ||
      lowerNama.includes("sandal") ||
      lowerNama.includes("crocs"));
  const isBottom =
    !isAccessory &&
    (lowerKat.includes("bawahan") ||
      lowerKat.includes("celana") ||
      lowerKat.includes("jeans") ||
      lowerKat.includes("chino"));
  const isOuter =
    !isAccessory &&
    (lowerKat.includes("outer") ||
      lowerKat.includes("jaket") ||
      lowerKat.includes("blazer") ||
      lowerKat.includes("hoodie"));

  const isTshirt =
    !isAccessory &&
    !isOuter &&
    !isBottom &&
    !isShoe &&
    (lowerKat.includes("kaos") ||
      lowerNama.includes("kaos") ||
      lowerNama.includes("t-shirt") ||
      lowerNama.includes("tee") ||
      lowerNama.includes("oversized"));

  const isBlazer =
    isOuter &&
    (lowerKat.includes("blazer") ||
      lowerNama.includes("blazer") ||
      lowerNama.includes("jas") ||
      lowerNama.includes("coat"));

  const isHoodie =
    isOuter &&
    !isBlazer &&
    (lowerNama.includes("hoodie") ||
      lowerNama.includes("fleece") ||
      lowerNama.includes("sweater"));

  const isJeans =
    isBottom &&
    (lowerNama.includes("jeans") || lowerNama.includes("denim"));

  const patternId = `garment-fill-${rawId}`;
  const shadowId = `garment-shadow-${rawId}`;
  const lensGradId = `lens-grad-${rawId}`;

  const renderPatternDefs = () => (
    <defs>
      <filter id={shadowId} x="-12%" y="-10%" width="124%" height="126%">
        <feDropShadow
          dx="0"
          dy="6"
          stdDeviation="6"
          floodColor="#0F172A"
          floodOpacity="0.08"
        />
      </filter>

      {motif === "Polos" && (
        <pattern
          id={patternId}
          width="8"
          height="8"
          patternUnits="userSpaceOnUse"
        >
          <rect width="8" height="8" fill={warnaHex} />
          <path
            d="M0 4H8M4 0V8"
            stroke={isLight ? "rgba(15,23,42,0.025)" : "rgba(255,255,255,0.025)"}
            strokeWidth="0.6"
          />
        </pattern>
      )}

      {motif === "Garis" && (
        <pattern
          id={patternId}
          width="14"
          height="14"
          patternUnits="userSpaceOnUse"
          patternTransform={isTshirt ? "rotate(90)" : "rotate(0)"}
        >
          <rect width="14" height="14" fill={warnaHex} />
          <line
            x1="4"
            y1="0"
            x2="4"
            y2="14"
            stroke={patternStrokePrimary}
            strokeWidth="2.6"
          />
          <line
            x1="10.5"
            y1="0"
            x2="10.5"
            y2="14"
            stroke={patternStrokeSecondary}
            strokeWidth="1.2"
          />
        </pattern>
      )}

      {motif === "Kotak-kotak" && (
        <pattern
          id={patternId}
          width="22"
          height="22"
          patternUnits="userSpaceOnUse"
        >
          <rect width="22" height="22" fill={warnaHex} />
          <rect
            x="0"
            y="0"
            width="11"
            height="11"
            fill={isLight ? "rgba(15,23,42,0.045)" : "rgba(255,255,255,0.05)"}
          />
          <line
            x1="0"
            y1="7"
            x2="22"
            y2="7"
            stroke={patternStrokePrimary}
            strokeWidth="2"
          />
          <line
            x1="7"
            y1="0"
            x2="7"
            y2="22"
            stroke={patternStrokePrimary}
            strokeWidth="2"
          />
          <line
            x1="0"
            y1="16"
            x2="22"
            y2="16"
            stroke={patternStrokeSecondary}
            strokeWidth="1.2"
          />
          <line
            x1="16"
            y1="0"
            x2="16"
            y2="22"
            stroke={patternStrokeSecondary}
            strokeWidth="1.2"
          />
        </pattern>
      )}

      <linearGradient id={lensGradId} x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#1E293B" stopOpacity="0.76" />
        <stop offset="55%" stopColor="#0F172A" stopOpacity="0.72" />
        <stop offset="100%" stopColor="#334155" stopOpacity="0.65" />
      </linearGradient>
    </defs>
  );

  // 0. AKSESORIS SUBTYPES (TOPI, JAM TANGAN, HEADSET, MASKER, KACAMATA)
  if (isAccessory) {
    const frameEdgeStroke = isVeryDark ? "#334155" : outerStroke;

    // 0A. TOPI BASEBALL
    if (
      lowerNama.includes("topi") ||
      lowerNama.includes("baseball") ||
      lowerNama.includes("cap")
    ) {
      return (
        <svg
          viewBox="0 0 220 220"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={className}
          role="img"
          aria-label={nama || "Ilustrasi Topi Baseball"}
        >
          {renderPatternDefs()}
          <g filter={`url(#${shadowId})`}>
            {/* Structured 6-Panel Crown Dome */}
            <path
              d="M42 126C42 78 68 50 108 50C148 50 172 78 174 124C144 118 78 118 42 126Z"
              fill={`url(#${patternId})`}
              stroke={frameEdgeStroke}
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            {/* Crown Panel Seams & Top Button */}
            <path
              d="M108 50C90 72 80 96 78 121M108 50C126 72 136 96 138 121"
              stroke={seamStroke}
              strokeWidth="1.5"
            />
            <ellipse
              cx="108"
              cy="49"
              rx="7"
              ry="4"
              fill={warnaHex}
              stroke={frameEdgeStroke}
              strokeWidth="1.8"
            />
            {/* Breathable Eyelet Vents */}
            <circle cx="88" cy="76" r="2.2" fill={seamStroke} />
            <circle cx="128" cy="76" r="2.2" fill={seamStroke} />
            {/* Curved Visor Bill */}
            <path
              d="M42 124C76 116 138 116 174 124L202 144C196 156 160 162 126 156C88 150 56 138 42 124Z"
              fill={`url(#${patternId})`}
              stroke={frameEdgeStroke}
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <path
              d="M54 130C92 124 148 128 192 144"
              stroke={seamStroke}
              strokeWidth="1.4"
              strokeDasharray="4 2"
            />
          </g>
        </svg>
      );
    }

    // 0B. JAM TANGAN KULIT
    if (lowerNama.includes("jam") || lowerNama.includes("watch")) {
      return (
        <svg
          viewBox="0 0 220 220"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={className}
          role="img"
          aria-label={nama || "Ilustrasi Jam Tangan"}
        >
          {renderPatternDefs()}
          <g filter={`url(#${shadowId})`}>
            {/* Top & Bottom Stitched Leather Straps */}
            <rect
              x="88"
              y="22"
              width="44"
              height="62"
              rx="6"
              fill={`url(#${patternId})`}
              stroke={frameEdgeStroke}
              strokeWidth="2.1"
            />
            <rect
              x="88"
              y="136"
              width="44"
              height="62"
              rx="6"
              fill={`url(#${patternId})`}
              stroke={frameEdgeStroke}
              strokeWidth="2.1"
            />
            {/* Buckle & Keeper Loop */}
            <rect
              x="85"
              y="38"
              width="50"
              height="8"
              rx="2"
              fill={shadeFill}
              stroke={frameEdgeStroke}
              strokeWidth="1.5"
            />
            {[152, 166, 180].map((hy) => (
              <circle key={hy} cx="110" cy={hy} r="2.2" fill={seamStroke} />
            ))}
            {/* Metallic Lugs & Crown */}
            <rect
              x="150"
              y="104"
              width="8"
              height="12"
              rx="2"
              fill="#CBD5E1"
              stroke="#475569"
              strokeWidth="1.5"
            />
            {/* Brushed Metallic Watch Case & Clean White Dial */}
            <circle
              cx="110"
              cy="110"
              r="42"
              fill="#E2E8F0"
              stroke="#475569"
              strokeWidth="2.4"
            />
            <circle
              cx="110"
              cy="110"
              r="34"
              fill="#F8FAFC"
              stroke="#94A3B8"
              strokeWidth="1.6"
            />
            {/* Dial Hour Indices & Watch Hands */}
            <path
              d="M110 81V86M110 134V139M81 110H86M134 110H139"
              stroke="#0F172A"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <path
              d="M110 110L110 91M110 110L125 118"
              stroke="#0F5132"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
            <circle cx="110" cy="110" r="3.2" fill="#F59E0B" />
          </g>
        </svg>
      );
    }

    // 0C. HEADSET WIRELESS
    if (lowerNama.includes("headset") || lowerNama.includes("headphone")) {
      return (
        <svg
          viewBox="0 0 220 220"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={className}
          role="img"
          aria-label={nama || "Ilustrasi Headset Wireless"}
        >
          {renderPatternDefs()}
          <g filter={`url(#${shadowId})`}>
            {/* Padded Headband Arch */}
            <path
              d="M48 124V104C48 64 75 38 110 38C145 38 172 64 172 104V124"
              stroke={warnaHex}
              strokeWidth="14"
              strokeLinecap="round"
            />
            <path
              d="M48 124V104C48 64 75 38 110 38C145 38 172 64 172 104V124"
              stroke={frameEdgeStroke}
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            {/* Metallic Slider Arms */}
            <line
              x1="48"
              y1="114"
              x2="48"
              y2="132"
              stroke="#94A3B8"
              strokeWidth="5"
            />
            <line
              x1="172"
              y1="114"
              x2="172"
              y2="132"
              stroke="#94A3B8"
              strokeWidth="5"
            />
            {/* Left & Right Sculpted Oval Earcups */}
            <rect
              x="32"
              y="120"
              width="32"
              height="58"
              rx="16"
              fill={`url(#${patternId})`}
              stroke={frameEdgeStroke}
              strokeWidth="2.2"
            />
            <rect
              x="56"
              y="126"
              width="12"
              height="46"
              rx="6"
              fill="#334155"
              stroke={frameEdgeStroke}
              strokeWidth="1.6"
            />
            <rect
              x="156"
              y="120"
              width="32"
              height="58"
              rx="16"
              fill={`url(#${patternId})`}
              stroke={frameEdgeStroke}
              strokeWidth="2.2"
            />
            <rect
              x="152"
              y="126"
              width="12"
              height="46"
              rx="6"
              fill="#334155"
              stroke={frameEdgeStroke}
              strokeWidth="1.6"
            />
            {/* Wireless Status Accent Dot */}
            <circle cx="172" cy="162" r="2.6" fill="#10B981" />
          </g>
        </svg>
      );
    }

    // 0D. MASKER KAIN
    if (lowerNama.includes("masker") || lowerNama.includes("mask")) {
      return (
        <svg
          viewBox="0 0 220 220"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={className}
          role="img"
          aria-label={nama || "Ilustrasi Masker Kain"}
        >
          {renderPatternDefs()}
          <g filter={`url(#${shadowId})`}>
            {/* Elastic Ear Loops */}
            <path
              d="M54 88C26 86 22 136 56 138"
              stroke={frameEdgeStroke}
              strokeWidth="4"
              strokeLinecap="round"
            />
            <path
              d="M166 88C194 86 198 136 164 138"
              stroke={frameEdgeStroke}
              strokeWidth="4"
              strokeLinecap="round"
            />
            {/* 3D Ergonomic Cloth Mask Body */}
            <path
              d="M54 84C74 78 96 68 110 66C124 68 146 78 166 84L162 138C144 152 126 160 110 162C94 160 76 152 58 138L54 84Z"
              fill={`url(#${patternId})`}
              stroke={frameEdgeStroke}
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            {/* Center Vertical Contour Seam & Nose Wire Stitch */}
            <path
              d="M110 67C113 98 113 130 110 161"
              stroke={seamStroke}
              strokeWidth="1.8"
              strokeDasharray="4 2"
            />
            <path
              d="M62 88C84 82 98 74 110 72C122 74 136 82 158 88"
              stroke={seamStroke}
              strokeWidth="1.4"
            />
          </g>
        </svg>
      );
    }

    // 0E. DEFAULT AKSESORIS - KACAMATA UV EDITORIAL
    return (
      <svg
        viewBox="0 0 220 220"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        role="img"
        aria-label={nama || "Ilustrasi Kacamata Aksesoris"}
      >
        {renderPatternDefs()}
        <g filter={`url(#${shadowId})`}>
          {/* Perspective Folded Temple Arms (Behind Frame) */}
          <path
            d="M24 94L62 60C68 55 76 54 84 57L146 78"
            stroke={warnaHex}
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M24 94L62 60C68 55 76 54 84 57L146 78"
            stroke={frameEdgeStroke}
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.85"
          />
          <path
            d="M196 94L158 60C152 55 144 54 136 57L74 78"
            stroke={warnaHex}
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M196 94L158 60C152 55 144 54 136 57L74 78"
            stroke={frameEdgeStroke}
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.85"
          />

          {/* Main Sculpted Acetate Sunglasses Frame (Compound Path with Keyhole Bridge) */}
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M18 92C18 87.5 21.5 84 26 84H86C93 84 99 88 110 88C121 88 127 84 134 84H194C198.5 84 202 87.5 202 92V103C202 106 199.5 108 197 109L193 128C189.5 145 175 156 157 156H143C127 156 116 145 113.5 129L112 118C111.5 114.5 108.5 114.5 108 118L106.5 129C104 145 93 156 77 156H63C45 156 30.5 145 27 128L23 109C20.5 108 18 106 18 103V92ZM37 96C33.5 96 31 98.8 31.6 102.3L35 123C37.4 136.5 48.5 145 62.5 145H76C88.5 145 97.5 136.5 99.2 124L101.2 104.5C101.7 99.5 97.8 96 92.8 96H37ZM127.2 96C122.2 96 118.3 99.5 118.8 104.5L120.8 124C122.5 136.5 131.5 145 144 145H157.5C171.5 145 182.6 136.5 185 123L188.4 102.3C189 98.8 186.5 96 183 96H127.2Z"
            fill={`url(#${patternId})`}
            stroke={frameEdgeStroke}
            strokeWidth="2.2"
            strokeLinejoin="round"
          />

          {/* Left UV Tinted Lens */}
          <path
            d="M37 96H92.8C97.8 96 101.7 99.5 101.2 104.5L99.2 124C97.5 136.5 88.5 145 76 145H62.5C48.5 145 37.4 136.5 35 123L31.6 102.3C31 98.8 33.5 96 37 96Z"
            fill={`url(#${lensGradId})`}
            stroke={seamStroke}
            strokeWidth="1.2"
          />

          {/* Right UV Tinted Lens */}
          <path
            d="M127.2 96H183C186.5 96 189 98.8 188.4 102.3L185 123C182.6 136.5 171.5 145 157.5 145H144C131.5 145 122.5 136.5 120.8 124L118.8 104.5C118.3 99.5 122.2 96 127.2 96Z"
            fill={`url(#${lensGradId})`}
            stroke={seamStroke}
            strokeWidth="1.2"
          />

          {/* Diagonal Studio Lens Glare / UV Sheen */}
          <path
            d="M44 103L66 138M54 102L72 130"
            stroke="rgba(255, 255, 255, 0.34)"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <path
            d="M135 103L157 138M145 102L163 130"
            stroke="rgba(255, 255, 255, 0.34)"
            strokeWidth="3"
            strokeLinecap="round"
          />

          {/* Subtle Top Brow Rim Highlight */}
          <path
            d="M25 89H86C95 89 102 92 110 92C118 92 125 89 134 89H195"
            stroke={seamStroke}
            strokeWidth="1.2"
            strokeLinecap="round"
          />

          {/* Metallic Temple Hinge Rivets */}
          <rect x="23" y="94" width="6" height="2.6" rx="1.3" fill="#E2E8F0" />
          <rect x="191" y="94" width="6" height="2.6" rx="1.3" fill="#E2E8F0" />
        </g>
      </svg>
    );
  }

  // 1. ATASAN - KAOS OVERSIZED / T-SHIRT
  if (isTshirt) {
    return (
      <svg
        viewBox="0 0 220 220"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        role="img"
        aria-label={nama || "Ilustrasi Kaos"}
      >
        {renderPatternDefs()}
        <g filter={`url(#${shadowId})`}>
          {/* Main boxy tee body */}
          <path
            d="M74 36C85 45 97 49 110 49C123 49 135 45 146 36L194 62L174 112L152 101V184C152 187.3 149.3 190 146 190H74C70.7 190 68 187.3 68 184V101L46 112L26 62L74 36Z"
            fill={`url(#${patternId})`}
            stroke={outerStroke}
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          {/* Back neck interior */}
          <path
            d="M78 37C88 45 99 48 110 48C121 48 132 45 142 37C131 32 121 30 110 30C99 30 89 32 78 37Z"
            fill={shadeFill}
            stroke={outerStroke}
            strokeWidth="1.6"
          />
          {/* Ribbed crewneck band */}
          <path
            d="M74 36C85 47 97 52 110 52C123 52 135 47 146 36"
            stroke={seamStroke}
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          {/* Drop-shoulder & sleeve seams */}
          <path
            d="M68 101L58 55M152 101L162 55"
            stroke={seamStroke}
            strokeWidth="1.5"
            strokeDasharray="3 2"
          />
          {/* Hem & cuff twin-needle stitch */}
          <path
            d="M70 183H150M30 68L49 107M190 68L171 107"
            stroke={seamStroke}
            strokeWidth="1.3"
            strokeDasharray="3 2"
          />
          {/* Editorial drape shading */}
          <path
            d="M84 118C86 140 83 162 80 182"
            stroke={seamStroke}
            strokeWidth="1.4"
            strokeLinecap="round"
          />
          <path
            d="M136 126C134 146 136 164 139 182"
            stroke={seamStroke}
            strokeWidth="1.2"
            strokeLinecap="round"
          />
          {/* Brand neck label */}
          <rect
            x="103"
            y="36"
            width="14"
            height="6"
            rx="1.5"
            fill="#0F5132"
            opacity="0.85"
          />
        </g>
      </svg>
    );
  }

  // 2. OUTER - BLAZER TAILORED
  if (isBlazer) {
    return (
      <svg
        viewBox="0 0 220 220"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        role="img"
        aria-label={nama || "Ilustrasi Blazer"}
      >
        {renderPatternDefs()}
        <g filter={`url(#${shadowId})`}>
          {/* Inner collar stand */}
          <path
            d="M88 30H132L126 52H94L88 30Z"
            fill={shadeFill}
            stroke={outerStroke}
            strokeWidth="1.8"
          />
          {/* Left & Right Sleeves */}
          <path
            d="M62 46L32 162L54 168L74 88L62 46Z"
            fill={`url(#${patternId})`}
            stroke={outerStroke}
            strokeWidth="2.1"
            strokeLinejoin="round"
          />
          <path
            d="M158 46L188 162L166 168L146 88L158 46Z"
            fill={`url(#${patternId})`}
            stroke={outerStroke}
            strokeWidth="2.1"
            strokeLinejoin="round"
          />
          {/* Tailored Torso Panels */}
          <path
            d="M62 46L88 30L110 98L132 30L158 46L152 184C152 188 148 191 143 191H114L110 174L106 191H77C72 191 68 188 68 184L62 46Z"
            fill={`url(#${patternId})`}
            stroke={outerStroke}
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          {/* V-neck inner shirt hint */}
          <path
            d="M92 34L110 96L128 34C118 38 102 38 92 34Z"
            fill="#F8FAFC"
            stroke={outerStroke}
            strokeWidth="1.5"
          />
          {/* Notched Lapels */}
          <path
            d="M88 30L73 56L84 60L78 68L110 104"
            fill={highlightFill}
            stroke={outerStroke}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path
            d="M132 30L147 56L136 60L142 68L110 104"
            fill={highlightFill}
            stroke={outerStroke}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          {/* Center front overlap line & buttons */}
          <line
            x1="110"
            y1="104"
            x2="110"
            y2="175"
            stroke={outerStroke}
            strokeWidth="1.6"
          />
          <circle cx="106" cy="122" r="3" fill="#0F172A" stroke={buttonFill} strokeWidth="1" />
          <circle cx="106" cy="144" r="3" fill="#0F172A" stroke={buttonFill} strokeWidth="1" />
          {/* Chest welt pocket & Hip flap pockets */}
          <rect
            x="122"
            y="80"
            width="20"
            height="4.5"
            rx="1"
            fill={shadeFill}
            stroke={seamStroke}
            strokeWidth="1.3"
          />
          <rect
            x="74"
            y="142"
            width="24"
            height="9"
            rx="1.5"
            fill={shadeFill}
            stroke={seamStroke}
            strokeWidth="1.4"
          />
          <rect
            x="122"
            y="142"
            width="24"
            height="9"
            rx="1.5"
            fill={shadeFill}
            stroke={seamStroke}
            strokeWidth="1.4"
          />
        </g>
      </svg>
    );
  }

  // 2B. OUTER - HOODIE FLEECE
  if (isHoodie) {
    return (
      <svg
        viewBox="0 0 220 220"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        role="img"
        aria-label={nama || "Ilustrasi Hoodie"}
      >
        {renderPatternDefs()}
        <g filter={`url(#${shadowId})`}>
          {/* Cozy Back Hood Dome */}
          <path
            d="M74 48C74 26 90 18 110 18C130 18 146 26 146 48L138 58H82L74 48Z"
            fill={`url(#${patternId})`}
            stroke={outerStroke}
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          {/* Inner Hood Shadow */}
          <path
            d="M84 46C86 31 96 25 110 25C124 25 134 31 136 46C126 52 94 52 84 46Z"
            fill={shadeFill}
            stroke={seamStroke}
            strokeWidth="1.4"
          />
          {/* Sleeves */}
          <path
            d="M64 50L28 152L52 160L74 98L64 50Z"
            fill={`url(#${patternId})`}
            stroke={outerStroke}
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path
            d="M156 50L192 152L168 160L146 98L156 50Z"
            fill={`url(#${patternId})`}
            stroke={outerStroke}
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          {/* Fleece Torso */}
          <path
            d="M64 50L84 44C96 53 124 53 136 44L156 50L152 172H68L64 50Z"
            fill={`url(#${patternId})`}
            stroke={outerStroke}
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          {/* Ribbed Waistband & Cuffs */}
          <rect
            x="70"
            y="172"
            width="80"
            height="15"
            rx="4"
            fill={`url(#${patternId})`}
            stroke={outerStroke}
            strokeWidth="2"
          />
          <rect x="70" y="172" width="80" height="15" rx="4" fill={shadeFill} />
          <path
            d="M30 152L51 159L47 171L26 164L30 152Z"
            fill={shadeFill}
            stroke={outerStroke}
            strokeWidth="1.8"
          />
          <path
            d="M190 152L169 159L173 171L194 164L190 152Z"
            fill={shadeFill}
            stroke={outerStroke}
            strokeWidth="1.8"
          />
          {/* Kangaroo Pouch Pocket */}
          <path
            d="M82 128H138L144 152L136 168H84L76 152L82 128Z"
            fill={shadeFill}
            stroke={seamStroke}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          {/* Hood Drawstrings & Metallic Aglets */}
          <path
            d="M99 50V86M121 50V82"
            stroke="#E2E8F0"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <rect x="97.5" y="84" width="3" height="6" rx="1" fill="#94A3B8" />
          <rect x="119.5" y="80" width="3" height="6" rx="1" fill="#94A3B8" />
        </g>
      </svg>
    );
  }

  // 3. OUTER - JAKET BOMBER / MODERN JACKET
  if (isOuter) {
    return (
      <svg
        viewBox="0 0 220 220"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        role="img"
        aria-label={nama || "Ilustrasi Jaket Outer"}
      >
        {renderPatternDefs()}
        <g filter={`url(#${shadowId})`}>
          {/* Sleeves */}
          <path
            d="M64 46L28 148L52 158L74 96L64 46Z"
            fill={`url(#${patternId})`}
            stroke={outerStroke}
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path
            d="M156 46L192 148L168 158L146 96L156 46Z"
            fill={`url(#${patternId})`}
            stroke={outerStroke}
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          {/* Bomber Body */}
          <path
            d="M64 46L88 34H132L156 46L152 170H68L64 46Z"
            fill={`url(#${patternId})`}
            stroke={outerStroke}
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          {/* Ribbed Varsity Collar */}
          <path
            d="M88 34C96 48 124 48 132 34C124 27 96 27 88 34Z"
            fill={shadeFill}
            stroke={outerStroke}
            strokeWidth="2"
          />
          <path
            d="M88 34L110 52L132 34"
            stroke={seamStroke}
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          {/* Ribbed Bottom Waistband */}
          <rect
            x="70"
            y="170"
            width="80"
            height="16"
            rx="4"
            fill={`url(#${patternId})`}
            stroke={outerStroke}
            strokeWidth="2"
          />
          <rect x="70" y="170" width="80" height="16" rx="4" fill={shadeFill} />
          {/* Ribbed Cuffs */}
          <path
            d="M30 148L51 157L47 169L26 160L30 148Z"
            fill={shadeFill}
            stroke={outerStroke}
            strokeWidth="1.8"
          />
          <path
            d="M190 148L169 157L173 169L194 160L190 148Z"
            fill={shadeFill}
            stroke={outerStroke}
            strokeWidth="1.8"
          />
          {/* Center Metallic Zipper */}
          <line
            x1="110"
            y1="48"
            x2="110"
            y2="186"
            stroke="#94A3B8"
            strokeWidth="2.4"
          />
          <rect x="107.5" y="56" width="5" height="9" rx="1.5" fill="#CBD5E1" stroke="#475569" strokeWidth="1" />
          {/* Slanted Side Welt Pockets */}
          <path
            d="M78 126L90 156M142 126L130 156"
            stroke={seamStroke}
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          {/* Utility Sleeve Pocket Accent */}
          <rect
            x="44"
            y="84"
            width="12"
            height="18"
            rx="2"
            transform="rotate(18 44 84)"
            fill={shadeFill}
            stroke={seamStroke}
            strokeWidth="1.2"
          />
        </g>
      </svg>
    );
  }

  // 4. BAWAHAN - CELANA CHINO / JEANS / BAHAN
  if (isBottom) {
    return (
      <svg
        viewBox="0 0 220 220"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        role="img"
        aria-label={nama || "Ilustrasi Celana Bawahan"}
      >
        {renderPatternDefs()}
        <g filter={`url(#${shadowId})`}>
          {/* Trousers Silhouette */}
          <path
            d="M68 28H152L162 192H126L112 92H108L94 192H58L68 28Z"
            fill={`url(#${patternId})`}
            stroke={outerStroke}
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          {/* Waistband */}
          <path
            d="M68 28H152L153 43H67L68 28Z"
            fill={shadeFill}
            stroke={outerStroke}
            strokeWidth="1.9"
          />
          {/* Belt loops */}
          {[78, 96, 124, 142].map((lx) => (
            <rect
              key={lx}
              x={lx}
              y="27"
              width="4"
              height="17"
              rx="1"
              fill={`url(#${patternId})`}
              stroke={outerStroke}
              strokeWidth="1.3"
            />
          ))}
          {/* Top Waist Button */}
          <circle
            cx="110"
            cy="35.5"
            r="3"
            fill={isJeans ? "#F59E0B" : buttonFill}
            stroke={outerStroke}
            strokeWidth="1.2"
          />
          {/* Fly J-Stitch */}
          <path
            d="M110 43V78C110 83 115 86 120 86"
            stroke={isJeans ? "rgba(245, 158, 11, 0.7)" : seamStroke}
            strokeWidth="1.6"
            strokeDasharray={isJeans ? "3 1.5" : undefined}
            strokeLinecap="round"
          />
          {/* Front Pockets */}
          <path
            d="M67 46C76 58 84 64 90 66M153 46C144 58 136 64 130 66"
            stroke={isJeans ? "rgba(245, 158, 11, 0.7)" : seamStroke}
            strokeWidth="1.7"
            strokeLinecap="round"
          />
          {/* Tailored Crease Line (for Chino / Celana Bahan) or Knee Whiskers (for Jeans) */}
          {isJeans ? (
            <path
              d="M70 112H88M132 112H150M60 184H93M127 184H160"
              stroke="rgba(245, 158, 11, 0.55)"
              strokeWidth="1.3"
              strokeDasharray="3 2"
            />
          ) : (
            <path
              d="M82 68L76 186M138 68L144 186M59 185H93M127 185H161"
              stroke={seamStroke}
              strokeWidth="1.3"
              strokeLinecap="round"
            />
          )}
        </g>
      </svg>
    );
  }

  // 5. ALAS KAKI SUBTYPES (SANDAL SLIDE, CROCS, SNEAKERS / SEPATU)
  if (isShoe) {
    // 5A. SANDAL SLIDE
    if (lowerNama.includes("sandal") || lowerNama.includes("slide")) {
      return (
        <svg
          viewBox="0 0 220 220"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={className}
          role="img"
          aria-label={nama || "Ilustrasi Sandal Slide"}
        >
          {renderPatternDefs()}
          <g filter={`url(#${shadowId})`}>
            {/* Back Pair Slide Sandal */}
            <g transform="translate(10, -24) scale(0.92)" opacity="0.72">
              <rect
                x="30"
                y="142"
                width="162"
                height="16"
                rx="8"
                fill={`url(#${patternId})`}
                stroke={outerStroke}
                strokeWidth="2"
              />
              <path
                d="M86 142C90 106 132 106 142 142H86Z"
                fill={`url(#${patternId})`}
                stroke={outerStroke}
                strokeWidth="2"
              />
            </g>
            {/* Foreground Slide Sandal */}
            <g transform="translate(0, 12)">
              {/* Contoured Ergonomic Footbed */}
              <path
                d="M26 140C48 136 164 136 194 140C196 146 194 156 186 156H34C26 156 24 146 26 140Z"
                fill={`url(#${patternId})`}
                stroke={outerStroke}
                strokeWidth="2.2"
              />
              {/* Wide Cushioned Midfoot Strap */}
              <path
                d="M80 142C86 98 136 98 148 142C126 138 102 138 80 142Z"
                fill={`url(#${patternId})`}
                stroke={outerStroke}
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
              <path
                d="M90 124C106 116 124 116 138 124"
                stroke={seamStroke}
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              {/* Outsole Tread Grooves */}
              <line
                x1="34"
                y1="149"
                x2="186"
                y2="149"
                stroke={seamStroke}
                strokeWidth="1.4"
                strokeDasharray="6 4"
              />
            </g>
          </g>
        </svg>
      );
    }

    // 5B. CROCS KLASIK CLOG
    if (lowerNama.includes("crocs") || lowerNama.includes("clog")) {
      return (
        <svg
          viewBox="0 0 220 220"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={className}
          role="img"
          aria-label={nama || "Ilustrasi Crocs Klasik"}
        >
          {renderPatternDefs()}
          <g filter={`url(#${shadowId})`}>
            <g transform="translate(0, 8)">
              {/* Chunky Ventilated Clog Body */}
              <path
                d="M32 134C32 122 38 114 48 114H84C96 94 128 88 164 98C184 104 196 118 194 138C193 148 184 154 172 154H44C36 154 32 146 32 134Z"
                fill={`url(#${patternId})`}
                stroke={outerStroke}
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
              {/* Pivoting Heel Strap + Rivet */}
              <path
                d="M32 128C22 126 22 112 36 112L86 118"
                stroke={outerStroke}
                strokeWidth="6"
                strokeLinecap="round"
              />
              <path
                d="M32 128C22 126 22 112 36 112L86 118"
                stroke={warnaHex}
                strokeWidth="3.5"
                strokeLinecap="round"
              />
              <circle
                cx="86"
                cy="118"
                r="5.5"
                fill="#0F172A"
                stroke="#CBD5E1"
                strokeWidth="1.4"
              />
              {/* Signature Clog Ventilation Ports */}
              {[
                [124, 108],
                [140, 106],
                [156, 110],
                [132, 120],
                [148, 120],
                [166, 122],
              ].map(([vx, vy], idx) => (
                <circle
                  key={idx}
                  cx={vx}
                  cy={vy}
                  r="4"
                  fill={shadeFill}
                  stroke={seamStroke}
                  strokeWidth="1.3"
                />
              ))}
              {/* Textured Midsole Ridge */}
              <path
                d="M36 142H188"
                stroke={seamStroke}
                strokeWidth="2"
                strokeDasharray="5 3"
              />
            </g>
          </g>
        </svg>
      );
    }

    return (
      <svg
        viewBox="0 0 220 220"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        role="img"
        aria-label={nama || "Ilustrasi Alas Kaki"}
      >
        {renderPatternDefs()}
        <g filter={`url(#${shadowId})`}>
          {/* Back Pair Shoe (Subtle Depth Offset) */}
          <g transform="translate(8, -24) scale(0.92)" opacity="0.72">
            <path
              d="M36 142C36 125 42 104 52 96C62 103 78 106 90 98L136 118C158 126 186 128 192 142C194 147 192 152 186 152H40C37 152 36 148 36 142Z"
              fill={`url(#${patternId})`}
              stroke={outerStroke}
              strokeWidth="2"
            />
            <rect
              x="34"
              y="148"
              width="160"
              height="13"
              rx="6"
              fill="#F1F5F9"
              stroke={outerStroke}
              strokeWidth="1.8"
            />
          </g>

          {/* Foreground Hero Sneaker Profile */}
          <g transform="translate(0, 12)">
            {/* Upper Shoe Body */}
            <path
              d="M28 136C28 118 34 95 45 86C56 96 74 99 88 88L96 82C102 86 118 98 138 108C162 117 188 118 194 134C196 139 194 144 188 144H32C29 144 28 140 28 136Z"
              fill={`url(#${patternId})`}
              stroke={outerStroke}
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            {/* Heel Counter Accent */}
            <path
              d="M31 114C44 114 56 124 58 144H32C29 144 28 140 28 136C28 128 29 120 31 114Z"
              fill={shadeFill}
              stroke={seamStroke}
              strokeWidth="1.5"
            />
            {/* Heel Tab */}
            <path
              d="M38 92C44 90 48 93 51 98L35 104C34 99 35 94 38 92Z"
              fill="#0F5132"
            />
            {/* Quarter Stitch Curve & Toe Cap */}
            <path
              d="M78 144C82 124 98 112 124 114"
              stroke={seamStroke}
              strokeWidth="1.8"
              strokeLinecap="round"
            />
            <path
              d="M154 144C154 128 168 120 186 124"
              stroke={seamStroke}
              strokeWidth="1.6"
              strokeDasharray="3 2"
            />
            {/* Laces & Eyelets */}
            {[
              [96, 89, 108, 82],
              [106, 95, 118, 88],
              [116, 101, 128, 94],
              [126, 106, 138, 99],
            ].map(([x1, y1, x2, y2], idx) => (
              <g key={idx}>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="#FFFFFF"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                />
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="#64748B"
                  strokeWidth="0.9"
                  strokeLinecap="round"
                />
              </g>
            ))}
            {/* Cupsole Rubber Midsole */}
            <rect
              x="26"
              y="143"
              width="170"
              height="16"
              rx="7"
              fill="#FFFFFF"
              stroke={outerStroke}
              strokeWidth="2.1"
            />
            <line
              x1="32"
              y1="151"
              x2="190"
              y2="151"
              stroke="#CBD5E1"
              strokeWidth="1.4"
            />
          </g>
        </g>
      </svg>
    );
  }

  // 6. DEFAULT / ATASAN - KEMEJA OXFORD BUTTON-DOWN
  return (
    <svg
      viewBox="0 0 220 220"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label={nama || "Ilustrasi Kemeja Atasan"}
    >
      {renderPatternDefs()}
      <g filter={`url(#${shadowId})`}>
        {/* Long Sleeves */}
        <path
          d="M66 48L28 152L50 160L74 96L66 48Z"
          fill={`url(#${patternId})`}
          stroke={outerStroke}
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        <path
          d="M154 48L192 152L170 160L146 96L154 48Z"
          fill={`url(#${patternId})`}
          stroke={outerStroke}
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        {/* Shirt Torso */}
        <path
          d="M66 48L90 36H130L154 48L150 180C136 188 124 190 110 190C96 190 84 188 70 180L66 48Z"
          fill={`url(#${patternId})`}
          stroke={outerStroke}
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        {/* Buttoned Cuffs */}
        <path
          d="M28 152L50 160L46 171L24 163L28 152Z"
          fill={highlightFill}
          stroke={outerStroke}
          strokeWidth="1.8"
        />
        <path
          d="M192 152L170 160L174 171L196 163L192 152Z"
          fill={highlightFill}
          stroke={outerStroke}
          strokeWidth="1.8"
        />
        {/* Inner Neck Yoke */}
        <path
          d="M92 36C98 44 122 44 128 36C120 31 100 31 92 36Z"
          fill={shadeFill}
          stroke={outerStroke}
          strokeWidth="1.6"
        />
        {/* Center Button Placket */}
        <rect
          x="105"
          y="48"
          width="10"
          height="141"
          fill={highlightFill}
          stroke={seamStroke}
          strokeWidth="1.3"
        />
        {[66, 88, 110, 132, 154, 174].map((by) => (
          <circle
            key={by}
            cx="110"
            cy={by}
            r="2.2"
            fill={buttonFill}
            stroke={outerStroke}
            strokeWidth="1"
          />
        ))}
        {/* Pointed Oxford Collar */}
        <path
          d="M90 36L110 50L95 66L82 46L90 36Z"
          fill={`url(#${patternId})`}
          stroke={outerStroke}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M130 36L110 50L125 66L138 46L130 36Z"
          fill={`url(#${patternId})`}
          stroke={outerStroke}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M90 36L110 50L95 66L82 46L90 36ZM130 36L110 50L125 66L138 46L130 36Z"
          fill={highlightFill}
        />
        {/* Chest Patch Pocket */}
        <path
          d="M124 84H142V105L133 110L124 105V84Z"
          fill={`url(#${patternId})`}
          stroke={seamStroke}
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}
