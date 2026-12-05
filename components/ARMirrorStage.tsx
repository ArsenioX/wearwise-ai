"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  Camera,
  CameraOff,
  Sparkles,
  Hand,
  Eye,
  Download,
  RefreshCw,
  Box,
  LayoutGrid,
  Ruler,
  SlidersHorizontal,
} from "lucide-react";
import type { GarmentItem, GarmentPattern } from "@/context/WardrobeContext";
import {
  calculateBodyProfile,
  type BodyProfileMetrics,
} from "@/lib/bodyProfile";

export interface ARMirrorStageProps {
  atasan: GarmentItem | null;
  outer: GarmentItem | null;
  bawahan: GarmentItem | null;
  aksesoris: GarmentItem | null;
  tbCm: number;
  bbKg: number;
  onUpdateBodyProfile: (tbCm: number, bbKg: number) => void;
  outfitTitle: string;
  outfitScore: number;
  outfitIndexLabel: string;
  onCycleNextOutfit: () => void;
  onFallback3D: () => void;
  onFallback2D: () => void;
}

interface NormalizedLandmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

interface Point2D {
  x: number;
  y: number;
}

interface SmoothedBodyJoints {
  sh11: Point2D;
  sh12: Point2D;
  el13: Point2D;
  el14: Point2D;
  wr15: Point2D;
  wr16: Point2D;
  hip23: Point2D;
  hip24: Point2D;
  knee25: Point2D;
  knee26: Point2D;
  ankle27: Point2D;
  ankle28: Point2D;
  hasTorsoInit: boolean;
  hasLowerInit: boolean;
}

const WASM_CDN_PRIMARY =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm";
const WASM_CDN_FALLBACK =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm";
const POSE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
const HAND_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

const PALM_COOLDOWN_MS = 1500;
const PEACE_SNAPSHOT_COOLDOWN_MS = 2000;

const HAND_CONNECTIONS: [number, number][] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  [13, 17],
  [17, 18],
  [18, 19],
  [19, 20],
  [0, 17],
];

function isLightHex(hex: string): boolean {
  const clean = (hex || "#FFFFFF").replace("#", "");
  if (clean.length !== 6) return true;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 160;
}

function lerpPoint(prev: Point2D, next: Point2D, alpha: number): Point2D {
  return {
    x: prev.x + (next.x - prev.x) * alpha,
    y: prev.y + (next.y - prev.y) * alpha,
  };
}

function getFabricPattern(
  ctx: CanvasRenderingContext2D,
  cache: Map<string, CanvasPattern>,
  hex: string,
  motif: GarmentPattern
): CanvasPattern | string {
  const key = `${hex}-${motif}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const tile = document.createElement("canvas");
  tile.width = 40;
  tile.height = 40;
  const tCtx = tile.getContext("2d");
  if (!tCtx) return hex;

  tCtx.fillStyle = hex;
  tCtx.fillRect(0, 0, 40, 40);

  const light = isLightHex(hex);
  const primaryLine = light
    ? "rgba(15, 23, 42, 0.25)"
    : "rgba(248, 250, 252, 0.28)";
  const secondaryLine = light
    ? "rgba(15, 81, 50, 0.18)"
    : "rgba(245, 158, 11, 0.24)";

  if (motif === "Garis") {
    tCtx.fillStyle = primaryLine;
    tCtx.fillRect(6, 0, 4.5, 40);
    tCtx.fillRect(26, 0, 4.5, 40);
    tCtx.fillStyle = secondaryLine;
    tCtx.fillRect(17, 0, 2, 40);
  } else if (motif === "Kotak-kotak") {
    tCtx.fillStyle = light
      ? "rgba(15, 23, 42, 0.05)"
      : "rgba(255, 255, 255, 0.05)";
    tCtx.fillRect(0, 0, 20, 20);
    tCtx.fillRect(20, 20, 20, 20);
    tCtx.fillStyle = primaryLine;
    tCtx.fillRect(8, 0, 4, 40);
    tCtx.fillRect(0, 8, 40, 4);
    tCtx.fillStyle = secondaryLine;
    tCtx.fillRect(26, 0, 2, 40);
    tCtx.fillRect(0, 26, 40, 2);
  }

  const pattern = ctx.createPattern(tile, "repeat");
  if (pattern) {
    cache.set(key, pattern);
    return pattern;
  }
  return hex;
}

function isRaisedOpenPalm(hand: NormalizedLandmark[]): boolean {
  if (hand.length < 21) return false;
  const wrist = hand[0];
  const middleMcp = hand[9];
  if (middleMcp.y > 0.74 || wrist.y < middleMcp.y) return false;

  const indexOpen = hand[8].y < hand[6].y - 0.018;
  const middleOpen = hand[12].y < hand[10].y - 0.018;
  const ringOpen = hand[16].y < hand[14].y - 0.015;
  const pinkyOpen = hand[20].y < hand[18].y - 0.012;
  const thumbSpread =
    Math.hypot(hand[4].x - hand[5].x, hand[4].y - hand[5].y) > 0.045;

  return indexOpen && middleOpen && ringOpen && pinkyOpen && thumbSpread;
}

function isPeaceSignGesture(hand: NormalizedLandmark[]): boolean {
  if (hand.length < 21) return false;
  const wrist = hand[0];
  const middleMcp = hand[9];
  if (middleMcp.y > 0.78 || wrist.y < middleMcp.y) return false;

  const indexOpen = hand[8].y < hand[6].y - 0.022;
  const middleOpen = hand[12].y < hand[10].y - 0.022;
  const ringCurled = hand[16].y > hand[14].y - 0.005;
  const pinkyCurled = hand[20].y > hand[18].y - 0.005;
  const vGap = Math.hypot(hand[8].x - hand[12].x, hand[8].y - hand[12].y) > 0.028;

  return indexOpen && middleOpen && ringCurled && pinkyCurled && vGap;
}

function drawTaperedLimbSegment(
  ctx: CanvasRenderingContext2D,
  pStart: Point2D,
  pEnd: Point2D,
  wStart: number,
  wEnd: number,
  fillStyle: CanvasPattern | string,
  strokeCol: string
) {
  const dx = pEnd.x - pStart.x;
  const dy = pEnd.y - pStart.y;
  const len = Math.hypot(dx, dy);
  if (len < 4) return;
  const nx = -dy / len;
  const ny = dx / len;

  const sL = { x: pStart.x + nx * (wStart / 2), y: pStart.y + ny * (wStart / 2) };
  const sR = { x: pStart.x - nx * (wStart / 2), y: pStart.y - ny * (wStart / 2) };
  const eL = { x: pEnd.x + nx * (wEnd / 2), y: pEnd.y + ny * (wEnd / 2) };
  const eR = { x: pEnd.x - nx * (wEnd / 2), y: pEnd.y - ny * (wEnd / 2) };

  ctx.beginPath();
  ctx.moveTo(sL.x, sL.y);
  ctx.lineTo(eL.x, eL.y);
  ctx.lineTo(eR.x, eR.y);
  ctx.lineTo(sR.x, sR.y);
  ctx.closePath();
  ctx.fillStyle = fillStyle;
  ctx.fill();
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = 1.9;
  ctx.stroke();
}

/**
 * LAYER 1: BAWAHAN (TROUSERS / SHORTS FROM HIP 23,24 -> KNEE 25,26 -> ANKLE 27,28)
 */
function drawLayer1Bawahan(
  ctx: CanvasRenderingContext2D,
  patternCache: Map<string, CanvasPattern>,
  bawahan: GarmentItem,
  hip23: Point2D,
  hip24: Point2D,
  knee25: Point2D,
  knee26: Point2D,
  ankle27: Point2D,
  ankle28: Point2D,
  refShoulderSpan: number,
  metrics: BodyProfileMetrics
) {
  const hex = bawahan.warnaHex || "#1E293B";
  const light = isLightHex(hex);
  const strokeCol = light ? "rgba(71, 85, 105, 0.85)" : "rgba(15, 23, 42, 0.9)";
  const seamCol = light
    ? "rgba(71, 85, 105, 0.45)"
    : "rgba(248, 250, 252, 0.26)";

  const lowerName = bawahan.nama.toLowerCase();
  const isShorts = lowerName.includes("pendek") || lowerName.includes("short");
  const isJeans = lowerName.includes("jeans") || lowerName.includes("denim");

  const rawHipSpan = Math.hypot(hip24.x - hip23.x, hip24.y - hip23.y);
  const hipSpan =
    Math.max(rawHipSpan * 1.18, refShoulderSpan * 0.72) * metrics.widthScale;
  if (hipSpan < 18) return;

  const thighW = hipSpan * 0.54;
  const kneeW = hipSpan * 0.42;
  const ankleW = hipSpan * 0.33;
  const fabricFill = getFabricPattern(ctx, patternCache, hex, bawahan.motif);

  const is23Left = hip23.x <= hip24.x;
  const hLeft = is23Left ? hip23 : hip24;
  const hRight = is23Left ? hip24 : hip23;
  const kLeft = is23Left ? knee25 : knee26;
  const kRight = is23Left ? knee26 : knee25;
  const aLeft = is23Left ? ankle27 : ankle28;
  const aRight = is23Left ? ankle28 : ankle27;

  const hDx = hRight.x - hLeft.x;
  const hDy = hRight.y - hLeft.y;
  const hLen = Math.max(1, Math.hypot(hDx, hDy));
  const ux = hDx / hLen;
  const uy = hDy / hLen;
  let px = -uy;
  let py = ux;
  if (py < 0) {
    px = -px;
    py = -py;
  }

  ctx.save();
  ctx.globalAlpha = 0.94;
  ctx.shadowColor = "rgba(15, 23, 42, 0.22)";
  ctx.shadowBlur = 9;
  ctx.shadowOffsetY = 3;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  const legs = [
    { hip: hLeft, knee: kLeft, ankle: aLeft },
    { hip: hRight, knee: kRight, ankle: aRight },
  ];

  for (const leg of legs) {
    if (isShorts) {
      const shortEnd = {
        x: leg.hip.x + (leg.knee.x - leg.hip.x) * 0.82 * metrics.lengthScale,
        y: leg.hip.y + (leg.knee.y - leg.hip.y) * 0.82 * metrics.lengthScale,
      };
      drawTaperedLimbSegment(
        ctx,
        leg.hip,
        shortEnd,
        thighW,
        kneeW * 1.05,
        fabricFill,
        strokeCol
      );
    } else {
      drawTaperedLimbSegment(
        ctx,
        leg.hip,
        leg.knee,
        thighW,
        kneeW,
        fabricFill,
        strokeCol
      );
      ctx.beginPath();
      ctx.arc(leg.knee.x, leg.knee.y, kneeW * 0.48, 0, Math.PI * 2);
      ctx.fillStyle = fabricFill;
      ctx.fill();

      const scaledAnkle = {
        x:
          leg.knee.x +
          (leg.ankle.x - leg.knee.x) * Math.min(1.08, metrics.lengthScale),
        y:
          leg.knee.y +
          (leg.ankle.y - leg.knee.y) * Math.min(1.08, metrics.lengthScale),
      };
      drawTaperedLimbSegment(
        ctx,
        leg.knee,
        scaledAnkle,
        kneeW,
        ankleW,
        fabricFill,
        strokeCol
      );

      // Hem Cuff Line
      const sDx = scaledAnkle.x - leg.knee.x;
      const sDy = scaledAnkle.y - leg.knee.y;
      const sLen = Math.max(1, Math.hypot(sDx, sDy));
      const cNx = -sDy / sLen;
      const cNy = sDx / sLen;
      ctx.beginPath();
      ctx.moveTo(
        scaledAnkle.x + cNx * (ankleW * 0.5),
        scaledAnkle.y + cNy * (ankleW * 0.5)
      );
      ctx.lineTo(
        scaledAnkle.x - cNx * (ankleW * 0.5),
        scaledAnkle.y - cNy * (ankleW * 0.5)
      );
      ctx.strokeStyle = isJeans ? "rgba(245, 158, 11, 0.7)" : seamCol;
      ctx.lineWidth = 2.6;
      ctx.stroke();
    }
  }

  // Pelvis / Waistband Block Tucked Smoothly Under Atasan
  const midHipX = (hLeft.x + hRight.x) / 2;
  const midHipY = (hLeft.y + hRight.y) / 2;
  const outerPad = hipSpan * 0.16;
  const waistRise = hipSpan * 0.16;
  const crotchDrop = hipSpan * 0.34;

  const topL = {
    x: hLeft.x - ux * outerPad - px * waistRise,
    y: hLeft.y - uy * outerPad - py * waistRise,
  };
  const topR = {
    x: hRight.x + ux * outerPad - px * waistRise,
    y: hRight.y + uy * outerPad - py * waistRise,
  };
  const botR = {
    x: hRight.x + ux * (outerPad * 0.85) + px * crotchDrop,
    y: hRight.y + uy * (outerPad * 0.85) + py * crotchDrop,
  };
  const crotch = {
    x: midHipX + px * (crotchDrop * 1.08),
    y: midHipY + py * (crotchDrop * 1.08),
  };
  const botL = {
    x: hLeft.x - ux * (outerPad * 0.85) + px * crotchDrop,
    y: hLeft.y - uy * (outerPad * 0.85) + py * crotchDrop,
  };

  ctx.beginPath();
  ctx.moveTo(topL.x, topL.y);
  ctx.lineTo(topR.x, topR.y);
  ctx.lineTo(botR.x, botR.y);
  ctx.quadraticCurveTo(crotch.x, crotch.y, botL.x, botL.y);
  ctx.closePath();
  ctx.fillStyle = fabricFill;
  ctx.fill();
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = 1.9;
  ctx.stroke();

  // Fly J-Stitch
  ctx.shadowBlur = 0;
  ctx.beginPath();
  ctx.moveTo((topL.x + topR.x) / 2, (topL.y + topR.y) / 2);
  ctx.lineTo(crotch.x, crotch.y - hipSpan * 0.06);
  ctx.strokeStyle = isJeans ? "rgba(245, 158, 11, 0.7)" : seamCol;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.restore();
}

/**
 * LAYER 2: ATASAN & ARTICULATED SLEEVES
 * Anchored from Shoulders (11,12) to Hips (23,24) with concave chin-safe neck scoop
 * and live elbow-following sleeves (13,14 & 15,16).
 */
function drawLayer2Atasan(
  ctx: CanvasRenderingContext2D,
  patternCache: Map<string, CanvasPattern>,
  atasan: GarmentItem,
  sh11: Point2D,
  sh12: Point2D,
  el13: Point2D | null,
  el14: Point2D | null,
  wr15: Point2D | null,
  wr16: Point2D | null,
  hip23: Point2D,
  hip24: Point2D,
  metrics: BodyProfileMetrics
) {
  const hex = atasan.warnaHex || "#FFFFFF";
  const light = isLightHex(hex);
  const strokeCol = light ? "rgba(71, 85, 105, 0.86)" : "rgba(15, 23, 42, 0.9)";
  const seamCol = light
    ? "rgba(71, 85, 105, 0.5)"
    : "rgba(248, 250, 252, 0.3)";

  const lowerName = atasan.nama.toLowerCase();
  const isCrewneck =
    lowerName.includes("kaos") ||
    lowerName.includes("t-shirt") ||
    lowerName.includes("tee") ||
    lowerName.includes("oversized");

  const fabricFill = getFabricPattern(ctx, patternCache, hex, atasan.motif);

  // Pair each shoulder with its true anatomical arm & hip before sorting left/right
  const sideA = { sh: sh11, el: el13, wr: wr15, hip: hip23 };
  const sideB = { sh: sh12, el: el14, wr: wr16, hip: hip24 };
  const left = sideA.sh.x <= sideB.sh.x ? sideA : sideB;
  const right = sideA.sh.x <= sideB.sh.x ? sideB : sideA;

  const shDx = right.sh.x - left.sh.x;
  const shDy = right.sh.y - left.sh.y;
  const shSpan = Math.hypot(shDx, shDy);
  if (shSpan < 26) return;

  const ux = shDx / shSpan;
  const uy = shDy / shSpan;
  // Downward torso unit vector
  const shMid = {
    x: (left.sh.x + right.sh.x) / 2,
    y: (left.sh.y + right.sh.y) / 2,
  };
  const hipMid = {
    x: (left.hip.x + right.hip.x) / 2,
    y: (left.hip.y + right.hip.y) / 2,
  };
  const tDx = hipMid.x - shMid.x;
  const tDy = hipMid.y - shMid.y;
  const torsoLen = Math.max(shSpan * 1.15, Math.hypot(tDx, tDy));
  const vx = tDx / torsoLen;
  const vy = tDy / torsoLen;

  const shoulderOutPad = shSpan * 0.14 * metrics.widthScale;
  const waistOutPad = shSpan * 0.12 * metrics.widthScale;
  const hipOverlap = shSpan * 0.16 * metrics.lengthScale;

  const sOutL = {
    x: left.sh.x - ux * shoulderOutPad,
    y: left.sh.y - uy * shoulderOutPad,
  };
  const sOutR = {
    x: right.sh.x + ux * shoulderOutPad,
    y: right.sh.y + uy * shoulderOutPad,
  };

  // Neckline anchors & concave scoop dipping BELOW chin/collarbone
  const neckHalf = shSpan * 0.21;
  const neckL = {
    x: shMid.x - ux * neckHalf - vx * (shSpan * 0.03),
    y: shMid.y - uy * neckHalf - vy * (shSpan * 0.03),
  };
  const neckR = {
    x: shMid.x + ux * neckHalf - vx * (shSpan * 0.03),
    y: shMid.y + uy * neckHalf - vy * (shSpan * 0.03),
  };
  const neckScoopCtrl = {
    x: shMid.x + vx * (shSpan * (isCrewneck ? 0.17 : 0.14)),
    y: shMid.y + vy * (shSpan * (isCrewneck ? 0.17 : 0.14)),
  };

  // Waist/Hem bottom anchors overlapping cleanly over Bawahan
  const hemL = {
    x: left.hip.x - ux * waistOutPad + vx * hipOverlap,
    y: left.hip.y - uy * waistOutPad + vy * hipOverlap,
  };
  const hemR = {
    x: right.hip.x + ux * waistOutPad + vx * hipOverlap,
    y: right.hip.y + uy * waistOutPad + vy * hipOverlap,
  };
  const hemMidCtrl = {
    x: (hemL.x + hemR.x) / 2 + vx * (shSpan * 0.08),
    y: (hemL.y + hemR.y) / 2 + vy * (shSpan * 0.08),
  };

  ctx.save();
  ctx.globalAlpha = 0.95;
  ctx.shadowColor = "rgba(15, 23, 42, 0.24)";
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 3;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  // 1. Articulated Sleeves Following Elbow (13,14) & Wrist (15,16)
  const sleeveUpperW = shSpan * 0.34 * metrics.widthScale;
  const sleeveElbowW = shSpan * 0.27 * metrics.widthScale;
  const sleeveWristW = shSpan * 0.21 * metrics.widthScale;

  for (const arm of [
    { anchor: sOutL, sideSign: -1, el: left.el, wr: left.wr },
    { anchor: sOutR, sideSign: 1, el: right.el, wr: right.wr },
  ]) {
    const fallbackElbow = {
      x: arm.anchor.x + ux * arm.sideSign * shSpan * 0.24 + vx * shSpan * 0.62,
      y: arm.anchor.y + uy * arm.sideSign * shSpan * 0.24 + vy * shSpan * 0.62,
    };
    const elbowPt = arm.el ?? fallbackElbow;

    if (isCrewneck) {
      // Short boxy crew-neck T-shirt sleeve (~78% toward elbow)
      const teeEnd = {
        x: arm.anchor.x + (elbowPt.x - arm.anchor.x) * 0.78,
        y: arm.anchor.y + (elbowPt.y - arm.anchor.y) * 0.78,
      };
      drawTaperedLimbSegment(
        ctx,
        arm.anchor,
        teeEnd,
        sleeveUpperW * 1.05,
        sleeveElbowW * 1.08,
        fabricFill,
        strokeCol
      );
    } else {
      // Long shirt sleeve: Shoulder -> Elbow -> Wrist
      drawTaperedLimbSegment(
        ctx,
        arm.anchor,
        elbowPt,
        sleeveUpperW,
        sleeveElbowW,
        fabricFill,
        strokeCol
      );
      ctx.beginPath();
      ctx.arc(elbowPt.x, elbowPt.y, sleeveElbowW * 0.48, 0, Math.PI * 2);
      ctx.fillStyle = fabricFill;
      ctx.fill();

      const fallbackWrist = {
        x: elbowPt.x + (elbowPt.x - arm.anchor.x) * 0.85,
        y: elbowPt.y + (elbowPt.y - arm.anchor.y) * 0.85,
      };
      const wristPt = arm.wr ?? fallbackWrist;
      drawTaperedLimbSegment(
        ctx,
        elbowPt,
        wristPt,
        sleeveElbowW,
        sleeveWristW,
        fabricFill,
        strokeCol
      );
    }
  }

  // 2. Main Joint-Tracked Torso Body (With Concave Chin-Safe Neckline)
  ctx.beginPath();
  ctx.moveTo(neckL.x, neckL.y);
  ctx.quadraticCurveTo(neckScoopCtrl.x, neckScoopCtrl.y, neckR.x, neckR.y);
  ctx.lineTo(sOutR.x, sOutR.y);
  ctx.lineTo(hemR.x, hemR.y);
  ctx.quadraticCurveTo(hemMidCtrl.x, hemMidCtrl.y, hemL.x, hemL.y);
  ctx.lineTo(sOutL.x, sOutL.y);
  ctx.closePath();
  ctx.fillStyle = fabricFill;
  ctx.fill();
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = 2.1;
  ctx.stroke();

  // 3. Synchronized Collar & Placket Details (No Shadow Needed Inside)
  ctx.shadowBlur = 0;
  const neckBottomCenter = {
    x: 0.25 * neckL.x + 0.5 * neckScoopCtrl.x + 0.25 * neckR.x,
    y: 0.25 * neckL.y + 0.5 * neckScoopCtrl.y + 0.25 * neckR.y,
  };
  const hemCenter = {
    x: (hemL.x + hemR.x) / 2 + vx * (shSpan * 0.04),
    y: (hemL.y + hemR.y) / 2 + vy * (shSpan * 0.04),
  };

  if (isCrewneck) {
    // KAOS: Ribbed Crew-Neck Collar Trim Following the Concave Scoop
    ctx.beginPath();
    ctx.moveTo(neckL.x, neckL.y);
    ctx.quadraticCurveTo(neckScoopCtrl.x, neckScoopCtrl.y, neckR.x, neckR.y);
    ctx.strokeStyle = seamCol;
    ctx.lineWidth = 4.2;
    ctx.stroke();
  } else {
    // KEMEJA: Vertical Button Placket + Buttons + Folded Pointed Collar Wings
    const placketW = Math.max(5, shSpan * 0.055);
    ctx.beginPath();
    ctx.moveTo(neckBottomCenter.x, neckBottomCenter.y);
    ctx.lineTo(hemCenter.x, hemCenter.y);
    ctx.strokeStyle = light
      ? "rgba(226, 232, 240, 0.92)"
      : "rgba(255, 255, 255, 0.16)";
    ctx.lineWidth = placketW;
    ctx.stroke();

    // 5 Shirt Buttons along placket
    for (const t of [0.16, 0.33, 0.5, 0.67, 0.84]) {
      const bx = neckBottomCenter.x + (hemCenter.x - neckBottomCenter.x) * t;
      const by = neckBottomCenter.y + (hemCenter.y - neckBottomCenter.y) * t;
      ctx.beginPath();
      ctx.arc(bx, by, Math.max(2.2, shSpan * 0.015), 0, Math.PI * 2);
      ctx.fillStyle = light ? "#64748B" : "#E2E8F0";
      ctx.fill();
    }

    // Left & Right Folded Pointed Shirt Collar Flaps
    for (const side of [-1, 1] as const) {
      const nAnchor = side === -1 ? neckL : neckR;
      const tip = {
        x:
          neckBottomCenter.x +
          ux * side * (shSpan * 0.14) +
          vx * (shSpan * 0.09),
        y:
          neckBottomCenter.y +
          uy * side * (shSpan * 0.14) +
          vy * (shSpan * 0.09),
      };
      const outerWing = {
        x: nAnchor.x + ux * side * (shSpan * 0.04) + vx * (shSpan * 0.05),
        y: nAnchor.y + uy * side * (shSpan * 0.04) + vy * (shSpan * 0.05),
      };

      ctx.beginPath();
      ctx.moveTo(nAnchor.x, nAnchor.y);
      ctx.lineTo(neckBottomCenter.x, neckBottomCenter.y);
      ctx.lineTo(tip.x, tip.y);
      ctx.lineTo(outerWing.x, outerWing.y);
      ctx.closePath();
      ctx.fillStyle = fabricFill;
      ctx.fill();
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
  }

  ctx.restore();
}

/**
 * LAYER 3A: OUTER (OPEN-FRONT BLAZER / BOMBER / HOODIE REVEALING ATASAN + LAPELS)
 */
function drawLayer3Outer(
  ctx: CanvasRenderingContext2D,
  patternCache: Map<string, CanvasPattern>,
  outer: GarmentItem,
  sh11: Point2D,
  sh12: Point2D,
  el13: Point2D | null,
  el14: Point2D | null,
  wr15: Point2D | null,
  wr16: Point2D | null,
  hip23: Point2D,
  hip24: Point2D,
  metrics: BodyProfileMetrics
) {
  const hex = outer.warnaHex || "#1E3A8A";
  const light = isLightHex(hex);
  const strokeCol = light ? "rgba(71, 85, 105, 0.9)" : "rgba(15, 23, 42, 0.94)";
  const lapelOverlay = light
    ? "rgba(255, 255, 255, 0.5)"
    : "rgba(255, 255, 255, 0.14)";

  const lowerName = outer.nama.toLowerCase();
  const isBlazer = lowerName.includes("blazer") || lowerName.includes("jas");
  const isHoodie = lowerName.includes("hoodie") || lowerName.includes("fleece");

  const fabricFill = getFabricPattern(ctx, patternCache, hex, outer.motif);

  const sideA = { sh: sh11, el: el13, wr: wr15, hip: hip23 };
  const sideB = { sh: sh12, el: el14, wr: wr16, hip: hip24 };
  const left = sideA.sh.x <= sideB.sh.x ? sideA : sideB;
  const right = sideA.sh.x <= sideB.sh.x ? sideB : sideA;

  const shDx = right.sh.x - left.sh.x;
  const shDy = right.sh.y - left.sh.y;
  const shSpan = Math.hypot(shDx, shDy);
  if (shSpan < 26) return;

  const ux = shDx / shSpan;
  const uy = shDy / shSpan;
  const shMid = {
    x: (left.sh.x + right.sh.x) / 2,
    y: (left.sh.y + right.sh.y) / 2,
  };
  const hipMid = {
    x: (left.hip.x + right.hip.x) / 2,
    y: (left.hip.y + right.hip.y) / 2,
  };
  const tDx = hipMid.x - shMid.x;
  const tDy = hipMid.y - shMid.y;
  const torsoLen = Math.max(shSpan * 1.15, Math.hypot(tDx, tDy));
  const vx = tDx / torsoLen;
  const vy = tDy / torsoLen;

  const shoulderOutPad = shSpan * 0.18 * metrics.widthScale;
  const waistOutPad = shSpan * 0.16 * metrics.widthScale;
  const hipOverlap = shSpan * 0.2 * metrics.lengthScale;
  const openHalfGap = shSpan * 0.15;

  const sOutL = {
    x: left.sh.x - ux * shoulderOutPad,
    y: left.sh.y - uy * shoulderOutPad,
  };
  const sOutR = {
    x: right.sh.x + ux * shoulderOutPad,
    y: right.sh.y + uy * shoulderOutPad,
  };

  ctx.save();
  ctx.globalAlpha = 0.96;
  ctx.shadowColor = "rgba(15, 23, 42, 0.26)";
  ctx.shadowBlur = 11;
  ctx.shadowOffsetY = 3;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  // 1. Articulated Outer Sleeves Following Elbow & Wrist
  const sleeveUpperW = shSpan * 0.38 * metrics.widthScale;
  const sleeveElbowW = shSpan * 0.3 * metrics.widthScale;
  const sleeveWristW = shSpan * 0.24 * metrics.widthScale;

  for (const arm of [
    { anchor: sOutL, sideSign: -1, el: left.el, wr: left.wr },
    { anchor: sOutR, sideSign: 1, el: right.el, wr: right.wr },
  ]) {
    const elbowPt =
      arm.el ?? {
        x: arm.anchor.x + ux * arm.sideSign * shSpan * 0.25 + vx * shSpan * 0.62,
        y: arm.anchor.y + uy * arm.sideSign * shSpan * 0.25 + vy * shSpan * 0.62,
      };
    drawTaperedLimbSegment(
      ctx,
      arm.anchor,
      elbowPt,
      sleeveUpperW,
      sleeveElbowW,
      fabricFill,
      strokeCol
    );
    ctx.beginPath();
    ctx.arc(elbowPt.x, elbowPt.y, sleeveElbowW * 0.48, 0, Math.PI * 2);
    ctx.fillStyle = fabricFill;
    ctx.fill();

    const wristPt =
      arm.wr ?? {
        x: elbowPt.x + (elbowPt.x - arm.anchor.x) * 0.85,
        y: elbowPt.y + (elbowPt.y - arm.anchor.y) * 0.85,
      };
    drawTaperedLimbSegment(
      ctx,
      elbowPt,
      wristPt,
      sleeveElbowW,
      sleeveWristW,
      fabricFill,
      strokeCol
    );
  }

  // 2. Left & Right Open-Front Jacket Panels (Leaving Inner Atasan Visible)
  for (const side of [-1, 1] as const) {
    const shOuter = side === -1 ? sOutL : sOutR;
    const hipBase = side === -1 ? left.hip : right.hip;

    const neckOuter = {
      x: shMid.x + ux * side * (shSpan * 0.24) - vx * (shSpan * 0.04),
      y: shMid.y + uy * side * (shSpan * 0.24) - vy * (shSpan * 0.04),
    };
    const innerTop = {
      x: shMid.x + ux * side * openHalfGap + vx * (shSpan * 0.14),
      y: shMid.y + uy * side * openHalfGap + vy * (shSpan * 0.14),
    };
    const innerBottom = {
      x: hipMid.x + ux * side * openHalfGap + vx * hipOverlap,
      y: hipMid.y + uy * side * openHalfGap + vy * hipOverlap,
    };
    const outerBottom = {
      x: hipBase.x + ux * side * waistOutPad + vx * hipOverlap,
      y: hipBase.y + uy * side * waistOutPad + vy * hipOverlap,
    };

    ctx.beginPath();
    ctx.moveTo(neckOuter.x, neckOuter.y);
    ctx.lineTo(shOuter.x, shOuter.y);
    ctx.lineTo(outerBottom.x, outerBottom.y);
    ctx.lineTo(innerBottom.x, innerBottom.y);
    ctx.lineTo(innerTop.x, innerTop.y);
    ctx.closePath();
    ctx.fillStyle = fabricFill;
    ctx.fill();
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Open Lapel Detail Along Inner Chest Edge (Blazer / Bomber)
    ctx.shadowBlur = 0;
    if (isBlazer || !isHoodie) {
      const lapelOuterPeak = {
        x:
          shMid.x +
          ux * side * (openHalfGap + shSpan * (isBlazer ? 0.15 : 0.1)) +
          vx * (shSpan * (isBlazer ? 0.22 : 0.16)),
        y:
          shMid.y +
          uy * side * (openHalfGap + shSpan * (isBlazer ? 0.15 : 0.1)) +
          vy * (shSpan * (isBlazer ? 0.22 : 0.16)),
      };
      const lapelEnd = {
        x:
          innerTop.x +
          (innerBottom.x - innerTop.x) * (isBlazer ? 0.52 : 0.32),
        y:
          innerTop.y +
          (innerBottom.y - innerTop.y) * (isBlazer ? 0.52 : 0.32),
      };

      ctx.beginPath();
      ctx.moveTo(neckOuter.x, neckOuter.y);
      ctx.lineTo(lapelOuterPeak.x, lapelOuterPeak.y);
      ctx.lineTo(lapelEnd.x, lapelEnd.y);
      ctx.lineTo(innerTop.x, innerTop.y);
      ctx.closePath();
      ctx.fillStyle = lapelOverlay;
      ctx.fill();
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Bomber Metallic Zipper Edge
      if (!isBlazer) {
        ctx.beginPath();
        ctx.moveTo(innerTop.x, innerTop.y);
        ctx.lineTo(innerBottom.x, innerBottom.y);
        ctx.strokeStyle = "#CBD5E1";
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }
    } else {
      // Hoodie Drawstrings
      ctx.beginPath();
      ctx.moveTo(innerTop.x, innerTop.y);
      ctx.lineTo(
        innerTop.x + vx * (shSpan * 0.28),
        innerTop.y + vy * (shSpan * 0.28)
      );
      ctx.strokeStyle = "#E2E8F0";
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
    ctx.shadowBlur = 11;
  }

  ctx.restore();
}

/**
 * LAYER 3B: AKSESORIS KACAMATA AT EYE LANDMARKS (2 & 5)
 * Curved semi-transparent lenses (rgba(15,23,42,0.72)), thin frame, and white sheen lines.
 */
function drawLayer3CurvedGlasses(
  ctx: CanvasRenderingContext2D,
  aksesoris: GarmentItem,
  eyeA: Point2D,
  eyeB: Point2D
) {
  const pL = eyeA.x <= eyeB.x ? eyeA : eyeB;
  const pR = eyeA.x <= eyeB.x ? eyeB : eyeA;
  const eyeDist = Math.hypot(pR.x - pL.x, pR.y - pL.y);
  if (eyeDist < 14) return;

  const cx = (pL.x + pR.x) / 2;
  const cy = (pL.y + pR.y) / 2;
  const angle = Math.atan2(pR.y - pL.y, pR.x - pL.x);

  const lensW = eyeDist * 0.82;
  const lensH = eyeDist * 0.58;
  const bridgeHalf = eyeDist * 0.11;
  const frameColor = aksesoris.warnaHex || "#0F172A";

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.shadowColor = "rgba(15, 23, 42, 0.22)";
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 2;

  // Draw Left & Right Curved Wayfarer-Style Semi-Transparent Lenses
  for (const side of [-1, 1] as const) {
    const innerX = side * bridgeHalf;
    const outerX = side * (bridgeHalf + lensW);
    const topY = -lensH * 0.46;
    const botY = lensH * 0.54;

    ctx.beginPath();
    ctx.moveTo(innerX, topY + lensH * 0.08);
    ctx.quadraticCurveTo(
      (innerX + outerX) / 2,
      topY - lensH * 0.08,
      outerX,
      topY + lensH * 0.1
    );
    ctx.bezierCurveTo(
      outerX + side * (lensW * 0.05),
      botY * 0.65,
      outerX - side * (lensW * 0.16),
      botY,
      (innerX + outerX) / 2,
      botY
    );
    ctx.bezierCurveTo(
      innerX + side * (lensW * 0.12),
      botY,
      innerX - side * (lensW * 0.02),
      botY * 0.55,
      innerX,
      topY + lensH * 0.08
    );
    ctx.closePath();

    // Semi-transparent UV lens tint (NOT a solid black block)
    ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
    ctx.fill();

    ctx.lineWidth = Math.max(2, eyeDist * 0.055);
    ctx.strokeStyle = frameColor;
    ctx.stroke();

    // Subtle Diagonal White Lens Sheen Streaks
    ctx.save();
    ctx.clip();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.5)";
    ctx.lineWidth = Math.max(2, lensW * 0.08);
    ctx.lineCap = "round";
    const midLensX = (innerX + outerX) / 2;
    ctx.beginPath();
    ctx.moveTo(midLensX - lensW * 0.22, topY + lensH * 0.14);
    ctx.lineTo(midLensX - lensW * 0.02, botY - lensH * 0.16);
    ctx.stroke();

    ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
    ctx.lineWidth = Math.max(1.2, lensW * 0.04);
    ctx.beginPath();
    ctx.moveTo(midLensX + lensW * 0.04, topY + lensH * 0.16);
    ctx.lineTo(midLensX + lensW * 0.18, botY - lensH * 0.24);
    ctx.stroke();
    ctx.restore();
  }

  // Slim Curved Nose Bridge & Temple Hinges
  ctx.shadowBlur = 0;
  ctx.beginPath();
  ctx.moveTo(-bridgeHalf, -lensH * 0.22);
  ctx.quadraticCurveTo(0, -lensH * 0.36, bridgeHalf, -lensH * 0.22);
  ctx.strokeStyle = frameColor;
  ctx.lineWidth = Math.max(2.2, eyeDist * 0.055);
  ctx.stroke();

  ctx.fillStyle = "#E2E8F0";
  ctx.fillRect(-(bridgeHalf + lensW) - 2, -lensH * 0.32, 4, 2.2);
  ctx.fillRect(bridgeHalf + lensW - 2, -lensH * 0.32, 4, 2.2);

  ctx.restore();
}

export default function ARMirrorStage({
  atasan,
  outer,
  bawahan,
  aksesoris,
  tbCm,
  bbKg,
  onUpdateBodyProfile,
  outfitTitle,
  outfitScore,
  outfitIndexLabel,
  onCycleNextOutfit,
  onFallback3D,
  onFallback2D,
}: ARMirrorStageProps) {
  const [arStarted, setArStarted] = useState<boolean>(false);
  const [draftTb, setDraftTb] = useState<number>(tbCm);
  const [draftBb, setDraftBb] = useState<number>(bbKg);

  const bodyMetrics = calculateBodyProfile(
    arStarted ? tbCm : draftTb,
    arStarted ? bbKg : draftBb
  );

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const patternCacheRef = useRef<Map<string, CanvasPattern>>(new Map());
  const smoothedJointsRef = useRef<SmoothedBodyJoints>({
    sh11: { x: 0, y: 0 },
    sh12: { x: 0, y: 0 },
    el13: { x: 0, y: 0 },
    el14: { x: 0, y: 0 },
    wr15: { x: 0, y: 0 },
    wr16: { x: 0, y: 0 },
    hip23: { x: 0, y: 0 },
    hip24: { x: 0, y: 0 },
    knee25: { x: 0, y: 0 },
    knee26: { x: 0, y: 0 },
    ankle27: { x: 0, y: 0 },
    ankle28: { x: 0, y: 0 },
    hasTorsoInit: false,
    hasLowerInit: false,
  });

  const [showLandmarks, setShowLandmarks] = useState<boolean>(true);
  const showLandmarksRef = useRef<boolean>(true);
  useEffect(() => {
    showLandmarksRef.current = showLandmarks;
  }, [showLandmarks]);

  const [status, setStatus] = useState<
    "loading-ai" | "requesting-camera" | "ready" | "camera-denied" | "ai-error"
  >("loading-ai");
  const [errorDetail, setErrorDetail] = useState<string>("");
  const [gestureBanner, setGestureBanner] = useState<string>(
    "✋ Telapak terbuka: ganti outfit • ✌️ 2 jari: foto snapshot"
  );
  const [gestureActiveHighlight, setGestureActiveHighlight] =
    useState<boolean>(false);
  const [shutterFlash, setShutterFlash] = useState<boolean>(false);
  const [poseDetected, setPoseDetected] = useState<boolean>(false);
  const [retryCount, setRetryCount] = useState<number>(0);

  const lastPalmTsRef = useRef<number>(0);
  const lastPeaceTsRef = useRef<number>(0);
  const consecutivePalmRef = useRef<number>(0);
  const consecutivePeaceRef = useRef<number>(0);
  const poseDetectedRef = useRef<boolean>(false);

  const handleCaptureSnapshot = useCallback(() => {
    const srcCanvas = canvasRef.current;
    if (!srcCanvas || srcCanvas.width === 0) return;

    setShutterFlash(true);
    setTimeout(() => setShutterFlash(false), 220);

    const exportCanvas = document.createElement("canvas");
    exportCanvas.width = srcCanvas.width;
    exportCanvas.height = srcCanvas.height;
    const eCtx = exportCanvas.getContext("2d");
    if (!eCtx) return;

    eCtx.drawImage(srcCanvas, 0, 0);

    const pad = 16;
    const badgeW = Math.min(exportCanvas.width - 32, 360);
    const badgeH = 58;
    eCtx.fillStyle = "rgba(15, 81, 50, 0.92)";
    eCtx.beginPath();
    eCtx.roundRect(pad, exportCanvas.height - badgeH - pad, badgeW, badgeH, 14);
    eCtx.fill();

    eCtx.fillStyle = "#FFFFFF";
    eCtx.font = "bold 13px sans-serif";
    eCtx.fillText(
      `WearWise AI • ${outfitTitle}`,
      pad + 14,
      exportCanvas.height - badgeH - pad + 23
    );
    eCtx.fillStyle = "#A7F3D0";
    eCtx.font = "600 11px sans-serif";
    eCtx.fillText(
      `${bodyMetrics.tbCm}cm / ${bodyMetrics.bbKg}kg • Size ${bodyMetrics.size} • Skor S: ${outfitScore}/100`,
      pad + 14,
      exportCanvas.height - badgeH - pad + 42
    );

    const link = document.createElement("a");
    link.download = `wearwise-ar-${bodyMetrics.size}-${Date.now()}.png`;
    link.href = exportCanvas.toDataURL("image/png");
    link.click();
  }, [outfitTitle, outfitScore, bodyMetrics]);

  // Keep live props ref for RAF loop
  const liveRef = useRef({
    atasan,
    outer,
    bawahan,
    aksesoris,
    bodyMetrics,
    onCycleNextOutfit,
    handleCaptureSnapshot,
  });
  useEffect(() => {
    liveRef.current = {
      atasan,
      outer,
      bawahan,
      aksesoris,
      bodyMetrics,
      onCycleNextOutfit,
      handleCaptureSnapshot,
    };
  }, [
    atasan,
    outer,
    bawahan,
    aksesoris,
    bodyMetrics,
    onCycleNextOutfit,
    handleCaptureSnapshot,
  ]);

  // Start MediaPipe & getUserMedia ONLY AFTER user clicks "Mulai AR Fitting" (arStarted === true)
  useEffect(() => {
    if (!arStarted) return;

    let cancelled = false;
    let rafId: number | null = null;
    let mediaStream: MediaStream | null = null;
    let poseLandmarker: {
      detectForVideo: (
        video: HTMLVideoElement,
        timestamp: number
      ) => { landmarks?: NormalizedLandmark[][] };
      close: () => void;
    } | null = null;
    let handLandmarker: {
      detectForVideo: (
        video: HTMLVideoElement,
        timestamp: number
      ) => { landmarks?: NormalizedLandmark[][] };
      close: () => void;
    } | null = null;

    smoothedJointsRef.current.hasTorsoInit = false;
    smoothedJointsRef.current.hasLowerInit = false;

    async function initARMirror() {
      setStatus("loading-ai");
      setErrorDetail("");

      try {
        if (
          typeof navigator === "undefined" ||
          !navigator.mediaDevices ||
          !navigator.mediaDevices.getUserMedia
        ) {
          setStatus("camera-denied");
          setErrorDetail(
            "Browser ini tidak menyediakan akses kamera (pastikan berjalan di localhost atau HTTPS)."
          );
          return;
        }

        const vision = await import("@mediapipe/tasks-vision");
        if (cancelled) return;

        let filesetResolver;
        try {
          filesetResolver = await vision.FilesetResolver.forVisionTasks(
            WASM_CDN_PRIMARY
          );
        } catch {
          filesetResolver = await vision.FilesetResolver.forVisionTasks(
            WASM_CDN_FALLBACK
          );
        }
        if (cancelled) return;

        try {
          poseLandmarker = await vision.PoseLandmarker.createFromOptions(
            filesetResolver,
            {
              baseOptions: {
                modelAssetPath: POSE_MODEL_URL,
                delegate: "GPU",
              },
              runningMode: "VIDEO",
              numPoses: 1,
            }
          );
        } catch {
          poseLandmarker = await vision.PoseLandmarker.createFromOptions(
            filesetResolver,
            {
              baseOptions: {
                modelAssetPath: POSE_MODEL_URL,
                delegate: "CPU",
              },
              runningMode: "VIDEO",
              numPoses: 1,
            }
          );
        }

        try {
          handLandmarker = await vision.HandLandmarker.createFromOptions(
            filesetResolver,
            {
              baseOptions: {
                modelAssetPath: HAND_MODEL_URL,
                delegate: "GPU",
              },
              runningMode: "VIDEO",
              numHands: 1,
            }
          );
        } catch {
          handLandmarker = await vision.HandLandmarker.createFromOptions(
            filesetResolver,
            {
              baseOptions: {
                modelAssetPath: HAND_MODEL_URL,
                delegate: "CPU",
              },
              runningMode: "VIDEO",
              numHands: 1,
            }
          );
        }

        if (cancelled) return;
        setStatus("requesting-camera");

        try {
          mediaStream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: "user",
              width: { ideal: 960 },
              height: { ideal: 720 },
            },
            audio: false,
          });
        } catch {
          setStatus("camera-denied");
          setErrorDetail(
            "Izin akses kamera ditolak atau kamera sedang dipakai aplikasi lain. Izinkan akses kamera pada browser Anda lalu coba kembali."
          );
          return;
        }

        if (cancelled) {
          mediaStream.getTracks().forEach((t) => t.stop());
          return;
        }

        const videoEl = videoRef.current;
        if (!videoEl) return;
        videoEl.srcObject = mediaStream;
        await videoEl.play();

        if (cancelled) return;
        setStatus("ready");

        let lastVideoTime = -1;
        let cachedPose: NormalizedLandmark[] | null = null;
        let cachedHands: NormalizedLandmark[][] = [];

        const renderFrame = () => {
          if (cancelled) return;
          const video = videoRef.current;
          const canvas = canvasRef.current;

          if (
            video &&
            canvas &&
            video.readyState >= 2 &&
            video.videoWidth > 0 &&
            video.videoHeight > 0
          ) {
            const rect = canvas.getBoundingClientRect();
            const cw = Math.max(320, Math.round(rect.width));
            const ch = Math.max(320, Math.round(rect.height));
            if (canvas.width !== cw || canvas.height !== ch) {
              canvas.width = cw;
              canvas.height = ch;
            }

            const ctx = canvas.getContext("2d");
            if (ctx) {
              const vw = video.videoWidth;
              const vh = video.videoHeight;
              const scale = Math.max(cw / vw, ch / vh);
              const drawW = vw * scale;
              const drawH = vh * scale;
              const offsetX = (cw - drawW) / 2;
              const offsetY = (ch - drawH) / 2;

              // Draw horizontally mirrored camera feed
              ctx.save();
              ctx.clearRect(0, 0, cw, ch);
              ctx.translate(cw, 0);
              ctx.scale(-1, 1);
              ctx.drawImage(
                video,
                cw - offsetX - drawW,
                offsetY,
                drawW,
                drawH
              );
              ctx.restore();

              const nowMs = performance.now();
              if (video.currentTime !== lastVideoTime) {
                lastVideoTime = video.currentTime;
                try {
                  if (poseLandmarker) {
                    const pRes = poseLandmarker.detectForVideo(video, nowMs);
                    cachedPose =
                      pRes.landmarks && pRes.landmarks.length > 0
                        ? pRes.landmarks[0]
                        : null;
                  }
                  if (handLandmarker) {
                    const hRes = handLandmarker.detectForVideo(
                      video,
                      nowMs + 0.1
                    );
                    cachedHands = hRes.landmarks ?? [];
                  }
                } catch {
                  // Continue rendering video frame smoothly
                }
              }

              const mapPoint = (lm: NormalizedLandmark): Point2D => ({
                x: offsetX + (1 - lm.x) * drawW,
                y: offsetY + lm.y * drawH,
              });

              const pose = cachedPose;
              const lSh = pose?.[11];
              const rSh = pose?.[12];
              const hasShoulders =
                Boolean(lSh && rSh) &&
                (lSh?.visibility ?? 1) > 0.32 &&
                (rSh?.visibility ?? 1) > 0.32;

              if (hasShoulders !== poseDetectedRef.current) {
                poseDetectedRef.current = hasShoulders;
                setPoseDetected(hasShoulders);
              }

              if (hasShoulders && lSh && rSh && pose) {
                const {
                  atasan: curTop,
                  outer: curOuter,
                  bawahan: curBottom,
                  aksesoris: curAcc,
                  bodyMetrics: curMetrics,
                } = liveRef.current;

                const rawSh11 = mapPoint(lSh);
                const rawSh12 = mapPoint(rSh);
                const shSpan = Math.hypot(
                  rawSh12.x - rawSh11.x,
                  rawSh12.y - rawSh11.y
                );

                // Downward axis estimate if hips are outside laptop webcam crop
                const lHipLm = pose[23];
                const rHipLm = pose[24];
                const hipsVisible =
                  Boolean(lHipLm && rHipLm) &&
                  (lHipLm?.visibility ?? 0) > 0.28 &&
                  (rHipLm?.visibility ?? 0) > 0.28;

                const estHipDrop = shSpan * 1.42 * curMetrics.lengthScale;
                const rawHip23 =
                  hipsVisible && lHipLm
                    ? mapPoint(lHipLm)
                    : { x: rawSh11.x * 0.94 + rawSh12.x * 0.06, y: rawSh11.y + estHipDrop };
                const rawHip24 =
                  hipsVisible && rHipLm
                    ? mapPoint(rHipLm)
                    : { x: rawSh12.x * 0.94 + rawSh11.x * 0.06, y: rawSh12.y + estHipDrop };

                const el13Vis =
                  pose[13] && (pose[13].visibility ?? 0) > 0.25
                    ? mapPoint(pose[13])
                    : null;
                const el14Vis =
                  pose[14] && (pose[14].visibility ?? 0) > 0.25
                    ? mapPoint(pose[14])
                    : null;
                const wr15Vis =
                  pose[15] && (pose[15].visibility ?? 0) > 0.22
                    ? mapPoint(pose[15])
                    : null;
                const wr16Vis =
                  pose[16] && (pose[16].visibility ?? 0) > 0.22
                    ? mapPoint(pose[16])
                    : null;

                const sj = smoothedJointsRef.current;
                const alpha = 0.42;
                if (!sj.hasTorsoInit) {
                  sj.sh11 = rawSh11;
                  sj.sh12 = rawSh12;
                  sj.hip23 = rawHip23;
                  sj.hip24 = rawHip24;
                  if (el13Vis) sj.el13 = el13Vis;
                  if (el14Vis) sj.el14 = el14Vis;
                  if (wr15Vis) sj.wr15 = wr15Vis;
                  if (wr16Vis) sj.wr16 = wr16Vis;
                  sj.hasTorsoInit = true;
                } else {
                  sj.sh11 = lerpPoint(sj.sh11, rawSh11, alpha);
                  sj.sh12 = lerpPoint(sj.sh12, rawSh12, alpha);
                  sj.hip23 = lerpPoint(sj.hip23, rawHip23, alpha);
                  sj.hip24 = lerpPoint(sj.hip24, rawHip24, alpha);
                  if (el13Vis) {
                    sj.el13 =
                      sj.el13.x === 0
                        ? el13Vis
                        : lerpPoint(sj.el13, el13Vis, alpha);
                  }
                  if (el14Vis) {
                    sj.el14 =
                      sj.el14.x === 0
                        ? el14Vis
                        : lerpPoint(sj.el14, el14Vis, alpha);
                  }
                  if (wr15Vis) {
                    sj.wr15 =
                      sj.wr15.x === 0
                        ? wr15Vis
                        : lerpPoint(sj.wr15, wr15Vis, alpha);
                  }
                  if (wr16Vis) {
                    sj.wr16 =
                      sj.wr16.x === 0
                        ? wr16Vis
                        : lerpPoint(sj.wr16, wr16Vis, alpha);
                  }
                }

                // ================= LAYER 1: BAWAHAN (TROUSERS) =================
                const lKneeLm = pose[25];
                const rKneeLm = pose[26];
                const kneesVisible =
                  hipsVisible &&
                  Boolean(lKneeLm && rKneeLm) &&
                  (lKneeLm?.visibility ?? 0) > 0.25 &&
                  (rKneeLm?.visibility ?? 0) > 0.25;

                if (curBottom && kneesVisible && lKneeLm && rKneeLm) {
                  const rawK25 = mapPoint(lKneeLm);
                  const rawK26 = mapPoint(rKneeLm);
                  const lAnkLm = pose[27];
                  const rAnkLm = pose[28];
                  const rawA27 =
                    lAnkLm && (lAnkLm.visibility ?? 0) > 0.22
                      ? mapPoint(lAnkLm)
                      : {
                          x: rawK25.x + (rawK25.x - rawHip23.x) * 0.92,
                          y: rawK25.y + (rawK25.y - rawHip23.y) * 0.92,
                        };
                  const rawA28 =
                    rAnkLm && (rAnkLm.visibility ?? 0) > 0.22
                      ? mapPoint(rAnkLm)
                      : {
                          x: rawK26.x + (rawK26.x - rawHip24.x) * 0.92,
                          y: rawK26.y + (rawK26.y - rawHip24.y) * 0.92,
                        };

                  if (!sj.hasLowerInit) {
                    sj.knee25 = rawK25;
                    sj.knee26 = rawK26;
                    sj.ankle27 = rawA27;
                    sj.ankle28 = rawA28;
                    sj.hasLowerInit = true;
                  } else {
                    sj.knee25 = lerpPoint(sj.knee25, rawK25, alpha);
                    sj.knee26 = lerpPoint(sj.knee26, rawK26, alpha);
                    sj.ankle27 = lerpPoint(sj.ankle27, rawA27, alpha);
                    sj.ankle28 = lerpPoint(sj.ankle28, rawA28, alpha);
                  }

                  drawLayer1Bawahan(
                    ctx,
                    patternCacheRef.current,
                    curBottom,
                    sj.hip23,
                    sj.hip24,
                    sj.knee25,
                    sj.knee26,
                    sj.ankle27,
                    sj.ankle28,
                    shSpan,
                    curMetrics
                  );
                }

                // ================= LAYER 2: ATASAN & ARTICULATED SLEEVES =================
                if (curTop) {
                  drawLayer2Atasan(
                    ctx,
                    patternCacheRef.current,
                    curTop,
                    sj.sh11,
                    sj.sh12,
                    el13Vis ? sj.el13 : null,
                    el14Vis ? sj.el14 : null,
                    wr15Vis ? sj.wr15 : null,
                    wr16Vis ? sj.wr16 : null,
                    sj.hip23,
                    sj.hip24,
                    curMetrics
                  );
                }

                // ================= LAYER 3A: OUTER JACKET / BLAZER =================
                if (curOuter) {
                  drawLayer3Outer(
                    ctx,
                    patternCacheRef.current,
                    curOuter,
                    sj.sh11,
                    sj.sh12,
                    el13Vis ? sj.el13 : null,
                    el14Vis ? sj.el14 : null,
                    wr15Vis ? sj.wr15 : null,
                    wr16Vis ? sj.wr16 : null,
                    sj.hip23,
                    sj.hip24,
                    curMetrics
                  );
                }

                // ================= LAYER 3B: CURVED SEMI-TRANSPARENT GLASSES =================
                if (curAcc && pose[2] && pose[5]) {
                  drawLayer3CurvedGlasses(
                    ctx,
                    curAcc,
                    mapPoint(pose[2]),
                    mapPoint(pose[5])
                  );
                }

                // ================= CV POSE LANDMARK SKELETON =================
                if (showLandmarksRef.current) {
                  ctx.save();
                  const posePairs: [number, number][] = [
                    [11, 12],
                    [11, 23],
                    [12, 24],
                    [23, 24],
                    [11, 13],
                    [13, 15],
                    [12, 14],
                    [14, 16],
                    [23, 25],
                    [25, 27],
                    [24, 26],
                    [26, 28],
                  ];
                  ctx.strokeStyle = "#10B981";
                  ctx.lineWidth = 2.2;
                  for (const [iA, iB] of posePairs) {
                    const a = pose[iA];
                    const b = pose[iB];
                    if (
                      a &&
                      b &&
                      (a.visibility ?? 1) > 0.3 &&
                      (b.visibility ?? 1) > 0.3
                    ) {
                      const pa = mapPoint(a);
                      const pb = mapPoint(b);
                      ctx.beginPath();
                      ctx.moveTo(pa.x, pa.y);
                      ctx.lineTo(pb.x, pb.y);
                      ctx.stroke();
                    }
                  }

                  for (const idx of [
                    2, 5, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28,
                  ]) {
                    const lm = pose[idx];
                    if (lm && (lm.visibility ?? 1) > 0.3) {
                      const pt = mapPoint(lm);
                      ctx.beginPath();
                      ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
                      ctx.fillStyle = "#10B981";
                      ctx.fill();
                      ctx.lineWidth = 1.6;
                      ctx.strokeStyle = "#FFFFFF";
                      ctx.stroke();
                    }
                  }
                  ctx.restore();
                }
              }

              // ================= HAND GESTURES: ✋ NEXT OUTFIT (1.5s) & ✌️ SNAPSHOT (2s) =================
              let openPalmNow = false;
              let peaceSignNow = false;

              for (const hand of cachedHands) {
                if (isRaisedOpenPalm(hand)) {
                  openPalmNow = true;
                } else if (isPeaceSignGesture(hand)) {
                  peaceSignNow = true;
                }

                if (showLandmarksRef.current) {
                  ctx.save();
                  ctx.strokeStyle = "#F59E0B";
                  ctx.lineWidth = 2;
                  for (const [hA, hB] of HAND_CONNECTIONS) {
                    const pa = mapPoint(hand[hA]);
                    const pb = mapPoint(hand[hB]);
                    ctx.beginPath();
                    ctx.moveTo(pa.x, pa.y);
                    ctx.lineTo(pb.x, pb.y);
                    ctx.stroke();
                  }
                  for (const lm of hand) {
                    const pt = mapPoint(lm);
                    ctx.beginPath();
                    ctx.arc(pt.x, pt.y, 3.5, 0, Math.PI * 2);
                    ctx.fillStyle = "#FFFFFF";
                    ctx.fill();
                    ctx.strokeStyle = "#0F5132";
                    ctx.lineWidth = 1.5;
                    ctx.stroke();
                  }
                  ctx.restore();
                }
              }

              const now = Date.now();
              if (openPalmNow) {
                consecutivePalmRef.current += 1;
                consecutivePeaceRef.current = 0;
                if (
                  consecutivePalmRef.current >= 3 &&
                  now - lastPalmTsRef.current >= PALM_COOLDOWN_MS
                ) {
                  lastPalmTsRef.current = now;
                  consecutivePalmRef.current = 0;
                  liveRef.current.onCycleNextOutfit();
                  setGestureActiveHighlight(true);
                  setGestureBanner(
                    "✋ Telapak Terbuka! Berganti ke outfit berikutnya..."
                  );
                  setTimeout(() => {
                    setGestureActiveHighlight(false);
                    setGestureBanner(
                      "✋ Telapak terbuka: ganti outfit • ✌️ 2 jari: foto snapshot"
                    );
                  }, PALM_COOLDOWN_MS);
                }
              } else if (peaceSignNow) {
                consecutivePeaceRef.current += 1;
                consecutivePalmRef.current = 0;
                if (
                  consecutivePeaceRef.current >= 4 &&
                  now - lastPeaceTsRef.current >= PEACE_SNAPSHOT_COOLDOWN_MS
                ) {
                  lastPeaceTsRef.current = now;
                  consecutivePeaceRef.current = 0;
                  liveRef.current.handleCaptureSnapshot();
                  setGestureActiveHighlight(true);
                  setGestureBanner(
                    "✌️ Pose 2 Jari Terdeteksi! Foto snapshot berhasil diunduh!"
                  );
                  setTimeout(() => {
                    setGestureActiveHighlight(false);
                    setGestureBanner(
                      "✋ Telapak terbuka: ganti outfit • ✌️ 2 jari: foto snapshot"
                    );
                  }, PEACE_SNAPSHOT_COOLDOWN_MS);
                }
              } else {
                consecutivePalmRef.current = 0;
                consecutivePeaceRef.current = 0;
              }
            }
          }

          rafId = window.requestAnimationFrame(renderFrame);
        };

        rafId = window.requestAnimationFrame(renderFrame);
      } catch {
        if (!cancelled) {
          setStatus("ai-error");
          setErrorDetail(
            "Gagal memuat model MediaPipe Vision dari CDN. Periksa koneksi internet Anda atau coba muat ulang."
          );
        }
      }
    }

    initARMirror();

    return () => {
      cancelled = true;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (mediaStream) {
        mediaStream.getTracks().forEach((track) => track.stop());
      }
      try {
        poseLandmarker?.close();
        handLandmarker?.close();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [arStarted, retryCount]);

  const handleStartFitting = (e: React.FormEvent) => {
    e.preventDefault();
    const validated = calculateBodyProfile(draftTb, draftBb);
    setDraftTb(validated.tbCm);
    setDraftBb(validated.bbKg);
    onUpdateBodyProfile(validated.tbCm, validated.bbKg);
    setArStarted(true);
  };

  const handleOpenEditTbBb = () => {
    setDraftTb(tbCm);
    setDraftBb(bbKg);
    setArStarted(false);
  };

  // ================= PRE-CAMERA SETUP CARD (BEFORE getUserMedia) =================
  if (!arStarted) {
    const previewProfile = calculateBodyProfile(draftTb, draftBb);

    return (
      <div className="flex flex-col bg-[#F8FAFC] min-h-[460px] sm:min-h-[540px] justify-between">
        <div className="flex-1 flex items-center justify-center p-5 sm:p-8">
          <form
            onSubmit={handleStartFitting}
            className="w-full max-w-md rounded-3xl bg-[#FFFFFF] border border-[#E2E8F0] p-6 shadow-sm space-y-5"
          >
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-[#0F5132] text-white flex items-center justify-center shrink-0">
                <Ruler className="w-5 h-5 text-[#10B981]" />
              </div>
              <div>
                <span className="inline-block text-[10px] font-bold uppercase tracking-wider text-[#0F5132] bg-[#0F5132]/10 px-2 py-0.5 rounded-full">
                  Kalibrasi Proporsi Pra-Kamera
                </span>
                <h3 className="text-base sm:text-lg font-bold text-[#0F172A] mt-1">
                  Profil Tinggi &amp; Berat Badan
                </h3>
                <p className="text-xs text-slate-500 leading-relaxed mt-0.5">
                  Sesuaikan TB &amp; BB agar skala lebar/panjang baju dan celana pada AR Mirror serta Avatar 3D proporsional dengan postur Anda.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="ar-input-tb"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  Tinggi Badan (cm)
                </label>
                <input
                  id="ar-input-tb"
                  type="number"
                  min={135}
                  max={210}
                  value={draftTb}
                  onChange={(e) => {
                    const nextTb = Number(e.target.value);
                    setDraftTb(nextTb);
                    if (nextTb >= 135 && nextTb <= 210) {
                      onUpdateBodyProfile(nextTb, draftBb);
                    }
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-sm font-bold text-[#0F172A] focus:outline-none focus:bg-white focus:border-[#0F5132]"
                />
                <input
                  type="range"
                  min={145}
                  max={195}
                  value={Math.min(195, Math.max(145, draftTb || 168))}
                  onChange={(e) => {
                    const nextTb = Number(e.target.value);
                    setDraftTb(nextTb);
                    onUpdateBodyProfile(nextTb, draftBb);
                  }}
                  className="w-full mt-2 accent-[#0F5132] cursor-pointer"
                />
              </div>

              <div>
                <label
                  htmlFor="ar-input-bb"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  Berat Badan (kg)
                </label>
                <input
                  id="ar-input-bb"
                  type="number"
                  min={35}
                  max={160}
                  value={draftBb}
                  onChange={(e) => {
                    const nextBb = Number(e.target.value);
                    setDraftBb(nextBb);
                    if (nextBb >= 35 && nextBb <= 160) {
                      onUpdateBodyProfile(draftTb, nextBb);
                    }
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-sm font-bold text-[#0F172A] focus:outline-none focus:bg-white focus:border-[#0F5132]"
                />
                <input
                  type="range"
                  min={40}
                  max={120}
                  value={Math.min(120, Math.max(40, draftBb || 65))}
                  onChange={(e) => {
                    const nextBb = Number(e.target.value);
                    setDraftBb(nextBb);
                    onUpdateBodyProfile(draftTb, nextBb);
                  }}
                  className="w-full mt-2 accent-[#0F5132] cursor-pointer"
                />
              </div>
            </div>

            {/* Live Computed Size & Scale Factors Summary */}
            <div className="p-3.5 rounded-2xl bg-[#ECFDF5]/70 border border-[#10B981]/35 flex items-center justify-between gap-3">
              <div>
                <span className="block text-[10px] font-bold uppercase tracking-wider text-[#0F5132]">
                  Estimasi Ukuran &amp; Postur
                </span>
                <p className="text-xs font-semibold text-slate-700 mt-0.5">
                  Postur{" "}
                  <strong className="text-[#0F172A]">
                    {previewProfile.postur}
                  </strong>{" "}
                  • Lebar {previewProfile.widthScale}× • Panjang{" "}
                  {previewProfile.lengthScale}×
                </p>
              </div>
              <span className="px-3.5 py-1.5 rounded-xl bg-[#0F5132] text-white text-sm font-extrabold shrink-0">
                Size {previewProfile.size}
              </span>
            </div>

            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-2 py-3.5 px-5 rounded-2xl bg-[#0F5132] hover:bg-[#0c4128] text-white text-sm font-bold shadow-sm transition-colors cursor-pointer"
            >
              <Camera className="w-4 h-4 text-[#10B981]" />
              <span>Mulai AR Fitting</span>
            </button>
          </form>
        </div>

        <div className="px-4 sm:px-5 py-2.5 bg-white border-t border-[#E2E8F0] text-[11px] font-medium text-slate-500 text-center">
          Mode AR Mirror &amp; Gesture Control • Estimasi visual warna &amp; siluet (bukan pemindaian ukuran tubuh)
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col bg-[#FFFFFF]">
      {/* Top AR Controls Strip: CV Landmark Switch & Snapshot Button */}
      <div className="px-4 sm:px-5 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-2.5">
        <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
          <button
            type="button"
            role="switch"
            aria-checked={showLandmarks}
            onClick={() => setShowLandmarks((prev) => !prev)}
            className={`relative w-10 h-5.5 rounded-full transition-colors cursor-pointer ${
              showLandmarks ? "bg-[#10B981]" : "bg-slate-300"
            }`}
          >
            <span
              className={`absolute top-0.5 left-0.5 w-4.5 h-4.5 rounded-full bg-white shadow-xs transition-transform ${
                showLandmarks ? "translate-x-4.5" : "translate-x-0"
              }`}
            />
          </button>
          <span className="text-xs font-semibold text-[#0F172A] flex items-center gap-1.5">
            <Eye className="w-3.5 h-3.5 text-[#0F5132]" />
            <span>Tampilkan Titik Deteksi AI</span>
          </span>
        </label>

        <button
          type="button"
          disabled={status !== "ready"}
          onClick={handleCaptureSnapshot}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#0F5132] hover:bg-[#0c4128] disabled:opacity-45 text-white text-xs font-bold shadow-2xs transition-colors cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-[#F59E0B]" />
          <span>Ambil Foto Snapshot</span>
        </button>
      </div>

      {/* AR Mirror Canvas Viewport */}
      <div className="relative h-[460px] sm:h-[540px] w-full bg-[#0F172A] overflow-hidden flex items-center justify-center">
        <video
          ref={videoRef}
          playsInline
          muted
          className="hidden"
          aria-hidden="true"
        />

        <canvas
          ref={canvasRef}
          className={`w-full h-full block ${
            status === "ready" ? "opacity-100" : "opacity-0"
          } transition-opacity duration-300`}
        />

        {/* Subtle Camera Shutter Flash on Snapshot */}
        {shutterFlash && (
          <div
            className="pointer-events-none absolute inset-0 bg-white/75 transition-opacity"
            aria-hidden="true"
          />
        )}

        {/* LOADING AI / CAMERA STATE */}
        {(status === "loading-ai" || status === "requesting-camera") && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-[#F8FAFC] space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-[#0F5132]/10 text-[#0F5132] flex items-center justify-center animate-pulse">
              <Camera className="w-6 h-6" />
            </div>
            <div className="space-y-1 max-w-sm">
              <p className="text-sm font-bold text-[#0F172A]">
                {status === "loading-ai"
                  ? "Memuat Model AI MediaPipe (Pose & Hand Landmarker)..."
                  : "Meminta Izin Kamera Depan..."}
              </p>
              <p className="text-xs text-slate-500 leading-relaxed">
                Seluruh pemrosesan Computer Vision berjalan lokal di perangkat Anda tanpa mengunggah video ke server.
              </p>
            </div>
          </div>
        )}

        {/* FRIENDLY CAMERA DENIED / ERROR STATE */}
        {(status === "camera-denied" || status === "ai-error") && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-[#F8FAFC] space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center">
              <CameraOff className="w-6 h-6" />
            </div>
            <div className="space-y-1.5 max-w-md">
              <h3 className="text-base font-bold text-[#0F172A]">
                {status === "camera-denied"
                  ? "Kamera Belum Dapat Diakses"
                  : "Model AR Vision Belum Siap"}
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                {errorDetail}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setRetryCount((c) => c + 1)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F5132] text-white text-xs font-bold cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Coba Lagi</span>
              </button>
              <button
                type="button"
                onClick={onFallback3D}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#E2E8F0] text-slate-700 text-xs font-semibold cursor-pointer"
              >
                <Box className="w-3.5 h-3.5" />
                <span>Gunakan Avatar 3D</span>
              </button>
              <button
                type="button"
                onClick={onFallback2D}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#E2E8F0] text-slate-700 text-xs font-semibold cursor-pointer"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Buka Kolase 2D</span>
              </button>
            </div>
          </div>
        )}

        {/* LIVE HUD MINI IN MIRROR CORNERS */}
        {status === "ready" && (
          <>
            {/* Top-Left Mini HUD: TB/BB • Size • Skor S & Outfit Name */}
            <div className="pointer-events-none absolute top-3 left-3 max-w-[66%] sm:max-w-xs rounded-2xl bg-white/92 backdrop-blur-md border border-[#E2E8F0] p-3 shadow-md space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#0F5132]">
                  <Sparkles className="w-3 h-3 text-[#10B981]" />
                  {outfitIndexLabel}
                </span>
                <span className="px-2 py-0.5 rounded-lg bg-[#0F5132] text-white text-[10px] font-extrabold shrink-0">
                  {bodyMetrics.tbCm}/{bodyMetrics.bbKg} • Size {bodyMetrics.size} • S: {outfitScore}
                </span>
              </div>
              <p className="text-xs font-bold text-[#0F172A] truncate">
                {outfitTitle}
              </p>
              <p className="text-[10px] text-slate-600 truncate">
                {[atasan?.nama, bawahan?.nama, outer?.nama]
                  .filter(Boolean)
                  .join(" + ") || "Pilih Pakaian di Panel Kanan"}
              </p>
            </div>

            {/* Top-Right Corner: Pose Tracking Badge + "Ubah TB/BB" Button */}
            <div className="absolute top-3 right-3 flex flex-col items-end gap-1.5">
              <span
                className={`pointer-events-none inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold backdrop-blur-md border shadow-xs ${
                  poseDetected
                    ? "bg-[#ECFDF5]/92 border-[#10B981]/50 text-[#0F5132]"
                    : "bg-amber-50/92 border-[#F59E0B]/50 text-amber-900"
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    poseDetected
                      ? "bg-[#10B981] animate-ping"
                      : "bg-[#F59E0B]"
                  }`}
                />
                {poseDetected ? "Sendi Tubuh Aktif" : "Posisikan Bahu di Kamera"}
              </span>

              <button
                type="button"
                onClick={handleOpenEditTbBb}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white/92 hover:bg-white backdrop-blur-md border border-[#E2E8F0] text-[11px] font-bold text-[#0F172A] shadow-xs transition-colors cursor-pointer"
              >
                <SlidersHorizontal className="w-3 h-3 text-[#0F5132]" />
                <span>Ubah TB/BB</span>
              </button>
            </div>

            {/* Bottom Floating Gesture Status Pill */}
            <div className="pointer-events-none absolute bottom-3 inset-x-3 flex justify-center">
              <div
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-full backdrop-blur-md border text-xs font-semibold shadow-md transition-colors max-w-full ${
                  gestureActiveHighlight
                    ? "bg-[#0F5132]/95 border-[#10B981] text-white"
                    : "bg-white/90 border-[#E2E8F0] text-[#0F172A]"
                }`}
              >
                <Hand
                  className={`w-3.5 h-3.5 shrink-0 ${
                    gestureActiveHighlight ? "text-[#F59E0B]" : "text-[#0F5132]"
                  }`}
                />
                <span className="truncate">{gestureBanner}</span>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Mandatory AR Disclaimer Banner */}
      <div className="px-4 sm:px-5 py-2.5 bg-[#F8FAFC] border-t border-[#E2E8F0] text-[11px] font-medium text-slate-500 text-center">
        Mode AR Mirror &amp; Gesture Control • Estimasi visual warna &amp; siluet (bukan pemindaian ukuran tubuh)
      </div>
    </div>
  );
}
