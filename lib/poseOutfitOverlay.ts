import type { GarmentItem, GarmentPattern } from "@/context/WardrobeContext";
import type { BodyProfileMetrics } from "@/lib/bodyProfile";

export interface Point2D {
  x: number;
  y: number;
}

export interface PoseLandmarkInput {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
}

export interface PoseOutfitItems {
  atasan: GarmentItem | null;
  bawahan: GarmentItem | null;
  outer: GarmentItem | null;
  alasKaki?: GarmentItem | null;
  aksesoris: GarmentItem | null;
}

export function isLightHex(hex: string): boolean {
  const clean = (hex || "#FFFFFF").replace("#", "");
  if (clean.length !== 6) return true;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 160;
}

export function getFabricPattern(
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

export function drawTaperedLimbSegment(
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

export function drawLayer1Bawahan(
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
  if (hipSpan < 16) return;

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
          (leg.ankle.x - leg.knee.x) * Math.min(1.06, metrics.lengthScale),
        y:
          leg.knee.y +
          (leg.ankle.y - leg.knee.y) * Math.min(1.06, metrics.lengthScale),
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

  ctx.shadowBlur = 0;
  ctx.beginPath();
  ctx.moveTo((topL.x + topR.x) / 2, (topL.y + topR.y) / 2);
  ctx.lineTo(crotch.x, crotch.y - hipSpan * 0.06);
  ctx.strokeStyle = isJeans ? "rgba(245, 158, 11, 0.7)" : seamCol;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.restore();
}

export function drawFootwearOverlay(
  ctx: CanvasRenderingContext2D,
  alasKaki: GarmentItem,
  ankle27: Point2D,
  ankle28: Point2D,
  foot31: Point2D | null,
  foot32: Point2D | null,
  refShoulderSpan: number
) {
  const hex = alasKaki.warnaHex || "#F8FAFC";
  const light = isLightHex(hex);
  const strokeCol = light ? "#475569" : "#0F172A";
  const lower = alasKaki.nama.toLowerCase();
  const isSlide = lower.includes("sandal") || lower.includes("slide");
  const isCrocs = lower.includes("crocs") || lower.includes("clog");
  const isFormal =
    alasKaki.formalitas >= 4 ||
    lower.includes("pantofel") ||
    lower.includes("loafer");

  const shoeLen = Math.max(20, refShoulderSpan * 0.38);
  const shoeH = shoeLen * 0.46;

  ctx.save();
  ctx.shadowColor = "rgba(15, 23, 42, 0.25)";
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 2;

  const pairs = [
    { ankle: ankle27, toe: foot31, dirDefault: -0.25 },
    { ankle: ankle28, toe: foot32, dirDefault: 0.25 },
  ];

  for (const p of pairs) {
    const cx = p.toe ? (p.ankle.x + p.toe.x) / 2 : p.ankle.x + p.dirDefault * shoeLen * 0.3;
    const cy = p.toe ? (p.ankle.y + p.toe.y) / 2 : p.ankle.y + shoeH * 0.45;

    ctx.save();
    ctx.translate(cx, cy);

    if (isSlide) {
      // Sandal Slide: Sole + Wide Midfoot Strap
      ctx.fillStyle = hex;
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(-shoeLen * 0.5, shoeH * 0.12, shoeLen, shoeH * 0.34, 4);
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.roundRect(-shoeLen * 0.24, -shoeH * 0.28, shoeLen * 0.5, shoeH * 0.44, 6);
      ctx.fill();
      ctx.stroke();
    } else if (isCrocs) {
      // Crocs Clog: Chunky Upper + Ventilation Dots
      ctx.fillStyle = hex;
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(-shoeLen * 0.52, -shoeH * 0.34, shoeLen * 1.04, shoeH * 0.78, 9);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = light ? "#64748B" : "#CBD5E1";
      for (const vx of [-0.18, 0, 0.18]) {
        ctx.beginPath();
        ctx.arc(shoeLen * vx, -shoeH * 0.04, Math.max(1.6, shoeLen * 0.055), 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Sneakers / Formal Shoes
      ctx.fillStyle = hex;
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(-shoeLen * 0.5, -shoeH * 0.36, shoeLen, shoeH * 0.68, 7);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isFormal ? "#1E293B" : "#FFFFFF";
      ctx.beginPath();
      ctx.roundRect(-shoeLen * 0.52, shoeH * 0.2, shoeLen * 1.04, shoeH * 0.24, 4);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  ctx.restore();
}

export function drawLayer2Atasan(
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

  const sideA = { sh: sh11, el: el13, wr: wr15, hip: hip23 };
  const sideB = { sh: sh12, el: el14, wr: wr16, hip: hip24 };
  const left = sideA.sh.x <= sideB.sh.x ? sideA : sideB;
  const right = sideA.sh.x <= sideB.sh.x ? sideB : sideA;

  const shDx = right.sh.x - left.sh.x;
  const shDy = right.sh.y - left.sh.y;
  const shSpan = Math.hypot(shDx, shDy);
  if (shSpan < 22) return;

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
  const torsoLen = Math.max(shSpan * 1.12, Math.hypot(tDx, tDy));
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
    ctx.beginPath();
    ctx.moveTo(neckL.x, neckL.y);
    ctx.quadraticCurveTo(neckScoopCtrl.x, neckScoopCtrl.y, neckR.x, neckR.y);
    ctx.strokeStyle = seamCol;
    ctx.lineWidth = 4.2;
    ctx.stroke();
  } else {
    const placketW = Math.max(4.5, shSpan * 0.055);
    ctx.beginPath();
    ctx.moveTo(neckBottomCenter.x, neckBottomCenter.y);
    ctx.lineTo(hemCenter.x, hemCenter.y);
    ctx.strokeStyle = light
      ? "rgba(226, 232, 240, 0.92)"
      : "rgba(255, 255, 255, 0.16)";
    ctx.lineWidth = placketW;
    ctx.stroke();

    for (const t of [0.16, 0.33, 0.5, 0.67, 0.84]) {
      const bx = neckBottomCenter.x + (hemCenter.x - neckBottomCenter.x) * t;
      const by = neckBottomCenter.y + (hemCenter.y - neckBottomCenter.y) * t;
      ctx.beginPath();
      ctx.arc(bx, by, Math.max(2, shSpan * 0.015), 0, Math.PI * 2);
      ctx.fillStyle = light ? "#64748B" : "#E2E8F0";
      ctx.fill();
    }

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

export function drawLayer3Outer(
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
  if (shSpan < 22) return;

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
  const torsoLen = Math.max(shSpan * 1.12, Math.hypot(tDx, tDy));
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

      if (!isBlazer) {
        ctx.beginPath();
        ctx.moveTo(innerTop.x, innerTop.y);
        ctx.lineTo(innerBottom.x, innerBottom.y);
        ctx.strokeStyle = "#CBD5E1";
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }
    } else {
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
 * LAYER 3B: ALL ACCESSORY SUBTYPES AT EXACT ANATOMICAL LANDMARKS
 * - Kacamata -> Eyes (2, 5)
 * - Topi Baseball -> Forehead / Crown above Eyes (2, 5)
 * - Headset Wireless -> Ears (7, 8) + Crown Arch
 * - Masker Kain -> Nose (0) + Mouth (9, 10) + Ears (7, 8)
 * - Jam Tangan -> Wrist (15 or 16)
 */
export function drawLayer3Accessory(
  ctx: CanvasRenderingContext2D,
  aksesoris: GarmentItem,
  landmarks: (Point2D | null)[],
  refShoulderSpan: number
) {
  const lower = aksesoris.nama.toLowerCase();
  const hex = aksesoris.warnaHex || "#0F172A";
  const light = isLightHex(hex);
  const strokeCol = light ? "#475569" : "#334155";

  const eye2 = landmarks[2];
  const eye5 = landmarks[5];
  const nose0 = landmarks[0];
  const ear7 = landmarks[7];
  const ear8 = landmarks[8];

  // 1. JAM TANGAN KULIT (AT WRIST 15 OR 16)
  if (lower.includes("jam") || lower.includes("watch")) {
    const wr = landmarks[15] ?? landmarks[16];
    const el = landmarks[15] ? landmarks[13] : landmarks[14];
    if (!wr) return;

    const strapW = Math.max(8, refShoulderSpan * 0.14);
    const dialR = Math.max(5.5, refShoulderSpan * 0.065);
    const angle = el
      ? Math.atan2(wr.y - el.y, wr.x - el.x) + Math.PI / 2
      : 0;

    ctx.save();
    ctx.translate(wr.x, wr.y);
    ctx.rotate(angle);
    ctx.shadowColor = "rgba(15, 23, 42, 0.28)";
    ctx.shadowBlur = 5;

    ctx.fillStyle = hex;
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(-strapW / 2, -dialR * 0.55, strapW, dialR * 1.1, 3);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, dialR, 0, Math.PI * 2);
    ctx.fillStyle = "#F8FAFC";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#CBD5E1";
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -dialR * 0.6);
    ctx.moveTo(0, 0);
    ctx.lineTo(dialR * 0.5, 0);
    ctx.strokeStyle = "#0F5132";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.restore();
    return;
  }

  if (!eye2 || !eye5) return;
  const pL = eye2.x <= eye5.x ? eye2 : eye5;
  const pR = eye2.x <= eye5.x ? eye5 : eye2;
  const eyeDist = Math.hypot(pR.x - pL.x, pR.y - pL.y);
  if (eyeDist < 12) return;

  const eyeMidX = (pL.x + pR.x) / 2;
  const eyeMidY = (pL.y + pR.y) / 2;
  const headAngle = Math.atan2(pR.y - pL.y, pR.x - pL.x);

  // 2. TOPI BASEBALL (CROWN ABOVE EYES + CURVED VISOR BILL)
  if (
    lower.includes("topi") ||
    lower.includes("baseball") ||
    lower.includes("cap")
  ) {
    const capW = eyeDist * 2.55;
    const crownH = eyeDist * 1.45;

    ctx.save();
    ctx.translate(eyeMidX, eyeMidY - eyeDist * 0.52);
    ctx.rotate(headAngle);
    ctx.shadowColor = "rgba(15, 23, 42, 0.25)";
    ctx.shadowBlur = 8;

    // Crown Dome
    ctx.beginPath();
    ctx.moveTo(-capW / 2, 0);
    ctx.bezierCurveTo(
      -capW * 0.48,
      -crownH * 1.1,
      capW * 0.48,
      -crownH * 1.1,
      capW / 2,
      0
    );
    ctx.closePath();
    ctx.fillStyle = hex;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = strokeCol;
    ctx.stroke();

    // Curved Front Brim
    ctx.beginPath();
    ctx.moveTo(-capW * 0.54, 0);
    ctx.quadraticCurveTo(0, -eyeDist * 0.28, capW * 0.54, 0);
    ctx.quadraticCurveTo(0, eyeDist * 0.28, -capW * 0.54, 0);
    ctx.closePath();
    ctx.fillStyle = hex;
    ctx.fill();
    ctx.stroke();

    ctx.restore();
    return;
  }

  // 3. HEADSET WIRELESS (ARCH OVER CROWN + CUSHIONED EARCUPS)
  if (lower.includes("headset") || lower.includes("headphone")) {
    const headHalfW = ear7 && ear8
      ? Math.max(eyeDist * 1.25, Math.hypot(ear8.x - ear7.x, ear8.y - ear7.y) * 0.56)
      : eyeDist * 1.32;

    ctx.save();
    ctx.translate(eyeMidX, eyeMidY);
    ctx.rotate(headAngle);
    ctx.shadowColor = "rgba(15, 23, 42, 0.26)";
    ctx.shadowBlur = 7;

    // Over-Head Padded Arch
    ctx.beginPath();
    ctx.arc(0, 0, headHalfW, Math.PI, 0, false);
    ctx.strokeStyle = hex;
    ctx.lineWidth = Math.max(6, eyeDist * 0.22);
    ctx.lineCap = "round";
    ctx.stroke();

    // Left & Right Earcups
    const cupW = Math.max(8, eyeDist * 0.34);
    const cupH = Math.max(16, eyeDist * 0.72);
    ctx.fillStyle = hex;
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 1.8;
    for (const s of [-1, 1] as const) {
      ctx.beginPath();
      ctx.roundRect(s * headHalfW - cupW / 2, -cupH * 0.3, cupW, cupH, cupW / 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
    return;
  }

  // 4. MASKER KAIN (ERGONOMIC CLOTH MASK OVER NOSE & MOUTH)
  if (lower.includes("masker") || lower.includes("mask")) {
    const maskCenterX = nose0 ? nose0.x : eyeMidX;
    const maskCenterY = nose0 ? nose0.y + eyeDist * 0.36 : eyeMidY + eyeDist * 0.68;
    const maskW = eyeDist * 1.95;
    const maskH = eyeDist * 1.28;

    ctx.save();
    ctx.translate(maskCenterX, maskCenterY);
    ctx.rotate(headAngle);
    ctx.shadowColor = "rgba(15, 23, 42, 0.22)";
    ctx.shadowBlur = 6;

    // Ear loop lines
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-maskW * 0.48, -maskH * 0.22);
    ctx.lineTo(-maskW * 0.66, -maskH * 0.32);
    ctx.moveTo(maskW * 0.48, -maskH * 0.22);
    ctx.lineTo(maskW * 0.66, -maskH * 0.32);
    ctx.stroke();

    // Sculpted Cloth Mask Body
    ctx.beginPath();
    ctx.moveTo(0, -maskH * 0.52);
    ctx.quadraticCurveTo(maskW * 0.35, -maskH * 0.38, maskW * 0.5, -maskH * 0.24);
    ctx.lineTo(maskW * 0.44, maskH * 0.28);
    ctx.quadraticCurveTo(0, maskH * 0.58, -maskW * 0.44, maskH * 0.28);
    ctx.lineTo(-maskW * 0.5, -maskH * 0.24);
    ctx.quadraticCurveTo(-maskW * 0.35, -maskH * 0.38, 0, -maskH * 0.52);
    ctx.closePath();
    ctx.fillStyle = hex;
    ctx.fill();
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Center Seam
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.moveTo(0, -maskH * 0.48);
    ctx.lineTo(0, maskH * 0.48);
    ctx.strokeStyle = light ? "rgba(15,23,42,0.22)" : "rgba(255,255,255,0.25)";
    ctx.lineWidth = 1.4;
    ctx.setLineDash([3, 2]);
    ctx.stroke();

    ctx.restore();
    return;
  }

  // 5. DEFAULT: CURVED SEMI-TRANSPARENT UV EYEWEAR (KACAMATA)
  const lensW = eyeDist * 0.82;
  const lensH = eyeDist * 0.58;
  const bridgeHalf = eyeDist * 0.11;

  ctx.save();
  ctx.translate(eyeMidX, eyeMidY);
  ctx.rotate(headAngle);
  ctx.shadowColor = "rgba(15, 23, 42, 0.22)";
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 2;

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

    ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
    ctx.fill();

    ctx.lineWidth = Math.max(2, eyeDist * 0.055);
    ctx.strokeStyle = hex;
    ctx.stroke();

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

  ctx.shadowBlur = 0;
  ctx.beginPath();
  ctx.moveTo(-bridgeHalf, -lensH * 0.22);
  ctx.quadraticCurveTo(0, -lensH * 0.36, bridgeHalf, -lensH * 0.22);
  ctx.strokeStyle = hex;
  ctx.lineWidth = Math.max(2.2, eyeDist * 0.055);
  ctx.stroke();

  ctx.restore();
}
