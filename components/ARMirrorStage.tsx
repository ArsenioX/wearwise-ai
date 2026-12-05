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
} from "lucide-react";
import type { GarmentItem, GarmentPattern } from "@/context/WardrobeContext";

export interface ARMirrorStageProps {
  atasan: GarmentItem | null;
  outer: GarmentItem | null;
  bawahan: GarmentItem | null;
  aksesoris: GarmentItem | null;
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

interface SmoothedPoseGeometry {
  neckX: number;
  neckY: number;
  shoulderSpan: number;
  angle: number;
  torsoHeight: number;
  initialized: boolean;
}

const WASM_CDN_PRIMARY =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm";
const WASM_CDN_FALLBACK =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm";
const POSE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
const HAND_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

const GESTURE_COOLDOWN_MS = 1500;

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
  tile.width = 36;
  tile.height = 36;
  const tCtx = tile.getContext("2d");
  if (!tCtx) return hex;

  tCtx.fillStyle = hex;
  tCtx.fillRect(0, 0, 36, 36);

  const light = isLightHex(hex);
  const primaryLine = light
    ? "rgba(15, 23, 42, 0.22)"
    : "rgba(248, 250, 252, 0.24)";
  const secondaryLine = light
    ? "rgba(15, 81, 50, 0.16)"
    : "rgba(245, 158, 11, 0.20)";

  if (motif === "Garis") {
    tCtx.fillStyle = primaryLine;
    tCtx.fillRect(6, 0, 4, 36);
    tCtx.fillRect(24, 0, 4, 36);
    tCtx.fillStyle = secondaryLine;
    tCtx.fillRect(16, 0, 2, 36);
  } else if (motif === "Kotak-kotak") {
    tCtx.fillStyle = primaryLine;
    tCtx.fillRect(8, 0, 4, 36);
    tCtx.fillRect(0, 8, 36, 4);
    tCtx.fillStyle = secondaryLine;
    tCtx.fillRect(24, 0, 2, 36);
    tCtx.fillRect(0, 24, 36, 2);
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

  // Hand should be raised in upper/mid camera region and upright (wrist below middle MCP)
  if (middleMcp.y > 0.72 || wrist.y < middleMcp.y) return false;

  const indexOpen = hand[8].y < hand[6].y - 0.018;
  const middleOpen = hand[12].y < hand[10].y - 0.018;
  const ringOpen = hand[16].y < hand[14].y - 0.015;
  const pinkyOpen = hand[20].y < hand[18].y - 0.012;
  const thumbSpread =
    Math.hypot(hand[4].x - hand[5].x, hand[4].y - hand[5].y) > 0.048;

  return indexOpen && middleOpen && ringOpen && pinkyOpen && thumbSpread;
}

function drawInnerTopOverlay(
  ctx: CanvasRenderingContext2D,
  patternCache: Map<string, CanvasPattern>,
  item: GarmentItem,
  shoulderSpan: number,
  torsoH: number
) {
  const hex = item.warnaHex || "#FFFFFF";
  const light = isLightHex(hex);
  const strokeCol = light ? "rgba(71, 85, 105, 0.85)" : "rgba(15, 23, 42, 0.9)";
  const seamCol = light
    ? "rgba(71, 85, 105, 0.45)"
    : "rgba(248, 250, 252, 0.28)";

  const lowerName = item.nama.toLowerCase();
  const isTshirt =
    lowerName.includes("kaos") ||
    lowerName.includes("t-shirt") ||
    lowerName.includes("oversized");

  const halfChest = shoulderSpan * 0.64;
  const halfWaist = shoulderSpan * 0.56;
  const neckHalf = shoulderSpan * 0.21;
  const shoulderY = shoulderSpan * 0.12;
  const sleeveOutX = isTshirt ? shoulderSpan * 0.96 : shoulderSpan * 1.02;
  const sleeveOutY = isTshirt ? torsoH * 0.42 : torsoH * 0.78;
  const sleeveInY = isTshirt ? torsoH * 0.52 : torsoH * 0.84;
  const armpitY = torsoH * 0.32;

  ctx.save();
  ctx.globalAlpha = 0.92;
  ctx.fillStyle = getFabricPattern(ctx, patternCache, hex, item.motif);
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = 2.2;
  ctx.lineJoin = "round";

  ctx.beginPath();
  ctx.moveTo(-neckHalf, -shoulderSpan * 0.04);
  ctx.lineTo(-halfChest, shoulderY);
  ctx.lineTo(-sleeveOutX, sleeveOutY);
  ctx.lineTo(-sleeveOutX * 0.82, sleeveInY);
  ctx.lineTo(-halfChest * 0.88, armpitY);
  ctx.lineTo(-halfWaist, torsoH);
  ctx.quadraticCurveTo(0, torsoH * 1.06, halfWaist, torsoH);
  ctx.lineTo(halfChest * 0.88, armpitY);
  ctx.lineTo(sleeveOutX * 0.82, sleeveInY);
  ctx.lineTo(sleeveOutX, sleeveOutY);
  ctx.lineTo(halfChest, shoulderY);
  ctx.lineTo(neckHalf, -shoulderSpan * 0.04);
  ctx.quadraticCurveTo(0, shoulderSpan * 0.11, -neckHalf, -shoulderSpan * 0.04);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Collar & Placket Details
  if (isTshirt) {
    ctx.beginPath();
    ctx.moveTo(-neckHalf, -shoulderSpan * 0.03);
    ctx.quadraticCurveTo(0, shoulderSpan * 0.14, neckHalf, -shoulderSpan * 0.03);
    ctx.strokeStyle = seamCol;
    ctx.lineWidth = 4;
    ctx.stroke();
  } else {
    // Pointed Shirt Collar & Button Placket
    ctx.fillStyle = light ? "rgba(241, 245, 249, 0.9)" : "rgba(255,255,255,0.14)";
    ctx.fillRect(-shoulderSpan * 0.035, shoulderSpan * 0.06, shoulderSpan * 0.07, torsoH * 0.94);

    ctx.beginPath();
    ctx.moveTo(-neckHalf, -shoulderSpan * 0.04);
    ctx.lineTo(0, shoulderSpan * 0.11);
    ctx.lineTo(-neckHalf * 0.65, shoulderSpan * 0.2);
    ctx.lineTo(-neckHalf * 1.18, shoulderSpan * 0.05);
    ctx.closePath();
    ctx.moveTo(neckHalf, -shoulderSpan * 0.04);
    ctx.lineTo(0, shoulderSpan * 0.11);
    ctx.lineTo(neckHalf * 0.65, shoulderSpan * 0.2);
    ctx.lineTo(neckHalf * 1.18, shoulderSpan * 0.05);
    ctx.closePath();
    ctx.fillStyle = getFabricPattern(ctx, patternCache, hex, item.motif);
    ctx.fill();
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Buttons
    ctx.fillStyle = light ? "#94A3B8" : "#E2E8F0";
    for (let b = 0.24; b <= 0.86; b += 0.2) {
      ctx.beginPath();
      ctx.arc(0, torsoH * b, Math.max(2.2, shoulderSpan * 0.016), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

function drawOuterOverlay(
  ctx: CanvasRenderingContext2D,
  patternCache: Map<string, CanvasPattern>,
  outer: GarmentItem,
  shoulderSpan: number,
  torsoH: number
) {
  const hex = outer.warnaHex || "#1E3A8A";
  const light = isLightHex(hex);
  const strokeCol = light ? "rgba(71, 85, 105, 0.9)" : "rgba(15, 23, 42, 0.95)";
  const lapelFill = light
    ? "rgba(255, 255, 255, 0.45)"
    : "rgba(255, 255, 255, 0.12)";

  const lowerName = outer.nama.toLowerCase();
  const isBlazer = lowerName.includes("blazer") || lowerName.includes("jas");
  const isHoodie = lowerName.includes("hoodie") || lowerName.includes("fleece");

  const halfChest = shoulderSpan * 0.69;
  const halfHem = shoulderSpan * 0.61;
  const openGap = shoulderSpan * 0.13;
  const neckOuter = shoulderSpan * 0.24;
  const shoulderY = shoulderSpan * 0.1;
  const sleeveOutX = shoulderSpan * 1.08;
  const sleeveOutY = torsoH * 0.84;
  const sleeveInY = torsoH * 0.9;
  const armpitY = torsoH * 0.34;

  ctx.save();
  ctx.globalAlpha = 0.94;
  ctx.fillStyle = getFabricPattern(ctx, patternCache, hex, outer.motif);
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = 2.4;
  ctx.lineJoin = "round";

  // Hoodie Collar / Hood Halo Behind Neck
  if (isHoodie) {
    ctx.beginPath();
    ctx.arc(0, -shoulderSpan * 0.02, shoulderSpan * 0.34, Math.PI, 0, false);
    ctx.fill();
    ctx.stroke();
  }

  // Left & Right Open Jacket Panels
  for (const side of [-1, 1] as const) {
    ctx.beginPath();
    ctx.moveTo(side * neckOuter, -shoulderSpan * 0.05);
    ctx.lineTo(side * halfChest, shoulderY);
    ctx.lineTo(side * sleeveOutX, sleeveOutY);
    ctx.lineTo(side * sleeveOutX * 0.83, sleeveInY);
    ctx.lineTo(side * halfChest * 0.88, armpitY);
    ctx.lineTo(side * halfHem, torsoH * 1.02);
    ctx.lineTo(side * openGap, torsoH * 1.02);
    ctx.lineTo(side * openGap, shoulderSpan * 0.12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Blazer Notched Lapel
    if (isBlazer) {
      ctx.beginPath();
      ctx.moveTo(side * neckOuter, -shoulderSpan * 0.05);
      ctx.lineTo(side * (openGap + shoulderSpan * 0.16), shoulderSpan * 0.16);
      ctx.lineTo(side * openGap, torsoH * 0.48);
      ctx.lineTo(side * openGap, shoulderSpan * 0.1);
      ctx.closePath();
      ctx.fillStyle = lapelFill;
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = getFabricPattern(ctx, patternCache, hex, outer.motif);
    }
  }

  // Hoodie Drawstrings
  if (isHoodie) {
    ctx.strokeStyle = "#E2E8F0";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-openGap * 0.75, shoulderSpan * 0.1);
    ctx.lineTo(-openGap * 0.75, torsoH * 0.36);
    ctx.moveTo(openGap * 0.75, shoulderSpan * 0.1);
    ctx.lineTo(openGap * 0.75, torsoH * 0.34);
    ctx.stroke();
  }

  ctx.restore();
}

function drawGlassesOverlay(
  ctx: CanvasRenderingContext2D,
  aksesoris: GarmentItem,
  eyeLeft: { x: number; y: number },
  eyeRight: { x: number; y: number }
) {
  const pL = eyeLeft.x < eyeRight.x ? eyeLeft : eyeRight;
  const pR = eyeLeft.x < eyeRight.x ? eyeRight : eyeLeft;
  const eyeDist = Math.hypot(pR.x - pL.x, pR.y - pL.y);
  if (eyeDist < 14) return;

  const cx = (pL.x + pR.x) / 2;
  const cy = (pL.y + pR.y) / 2;
  const angle = Math.atan2(pR.y - pL.y, pR.x - pL.x);

  const lensW = eyeDist * 0.78;
  const lensH = eyeDist * 0.52;
  const gap = eyeDist * 0.2;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);

  ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
  ctx.strokeStyle = aksesoris.warnaHex || "#0F172A";
  ctx.lineWidth = Math.max(2.5, eyeDist * 0.08);

  // Left & Right Lenses
  ctx.beginPath();
  ctx.roundRect(-gap / 2 - lensW, -lensH / 2, lensW, lensH, 6);
  ctx.roundRect(gap / 2, -lensH / 2, lensW, lensH, 6);
  ctx.fill();
  ctx.stroke();

  // Bridge
  ctx.beginPath();
  ctx.moveTo(-gap / 2, -lensH * 0.12);
  ctx.lineTo(gap / 2, -lensH * 0.12);
  ctx.stroke();

  ctx.restore();
}

export default function ARMirrorStage({
  atasan,
  outer,
  aksesoris,
  outfitTitle,
  outfitScore,
  outfitIndexLabel,
  onCycleNextOutfit,
  onFallback3D,
  onFallback2D,
}: ARMirrorStageProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const patternCacheRef = useRef<Map<string, CanvasPattern>>(new Map());
  const smoothedPoseRef = useRef<SmoothedPoseGeometry>({
    neckX: 0,
    neckY: 0,
    shoulderSpan: 0,
    angle: 0,
    torsoHeight: 0,
    initialized: false,
  });

  // Live refs so RAF loop always accesses latest props/toggles without restarting camera
  const propsRef = useRef({
    atasan,
    outer,
    aksesoris,
    onCycleNextOutfit,
  });
  useEffect(() => {
    propsRef.current = { atasan, outer, aksesoris, onCycleNextOutfit };
  }, [atasan, outer, aksesoris, onCycleNextOutfit]);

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
    "Angkat telapak tangan terbuka ✋ untuk ganti outfit"
  );
  const [gestureCoolingDown, setGestureCoolingDown] = useState<boolean>(false);
  const [poseDetected, setPoseDetected] = useState<boolean>(false);
  const [retryCount, setRetryCount] = useState<number>(0);

  const lastGestureTsRef = useRef<number>(0);
  const consecutivePalmFramesRef = useRef<number>(0);
  const poseDetectedRef = useRef<boolean>(false);

  useEffect(() => {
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

        // 1. Dynamically import @mediapipe/tasks-vision on client only (SSR-safe for Vercel)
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

        // Create PoseLandmarker (GPU with CPU fallback)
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

        // Create HandLandmarker (GPU with CPU fallback)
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

        // 2. Request Front Webcam Stream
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
            "Izin akses kamera ditolak atau kamera sedang digunakan aplikasi lain. Silakan izinkan kamera pada bilah alamat browser Anda."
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
              // Cover-crop math so mirrored webcam fills the studio frame without stretching
              const vw = video.videoWidth;
              const vh = video.videoHeight;
              const scale = Math.max(cw / vw, ch / vh);
              const drawW = vw * scale;
              const drawH = vh * scale;
              const offsetX = (cw - drawW) / 2;
              const offsetY = (ch - drawH) / 2;

              // Draw horizontally mirrored webcam frame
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

              // Run MediaPipe inference when new video frame arrives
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
                    const hRes = handLandmarker.detectForVideo(video, nowMs + 0.1);
                    cachedHands = hRes.landmarks ?? [];
                  }
                } catch {
                  // Continue rendering video frame smoothly
                }
              }

              const mapPoint = (lm: NormalizedLandmark) => ({
                x: offsetX + (1 - lm.x) * drawW,
                y: offsetY + lm.y * drawH,
              });

              // ================= 1. POSE OVERLAY (ATASAN, OUTER, KACAMATA) =================
              const pose = cachedPose;
              const lShoulder = pose?.[11];
              const rShoulder = pose?.[12];
              const hasShoulders =
                Boolean(lShoulder && rShoulder) &&
                (lShoulder?.visibility ?? 1) > 0.35 &&
                (rShoulder?.visibility ?? 1) > 0.35;

              if (hasShoulders !== poseDetectedRef.current) {
                poseDetectedRef.current = hasShoulders;
                setPoseDetected(hasShoulders);
              }

              if (hasShoulders && lShoulder && rShoulder && pose) {
                const p11 = mapPoint(lShoulder);
                const p12 = mapPoint(rShoulder);

                // Sort left-most vs right-most on mirrored canvas so angle stays upright
                const leftPt = p11.x < p12.x ? p11 : p12;
                const rightPt = p11.x < p12.x ? p12 : p11;

                const rawSpan = Math.hypot(
                  rightPt.x - leftPt.x,
                  rightPt.y - leftPt.y
                );
                const rawAngle = Math.atan2(
                  rightPt.y - leftPt.y,
                  rightPt.x - leftPt.x
                );
                const rawNeckX = (leftPt.x + rightPt.x) / 2;
                const rawNeckY =
                  (leftPt.y + rightPt.y) / 2 - rawSpan * 0.08;

                const lHip = pose[23];
                const rHip = pose[24];
                let rawTorsoH = rawSpan * 1.48;
                if (
                  lHip &&
                  rHip &&
                  (lHip.visibility ?? 0) > 0.35 &&
                  (rHip.visibility ?? 0) > 0.35
                ) {
                  const p23 = mapPoint(lHip);
                  const p24 = mapPoint(rHip);
                  const hipMidX = (p23.x + p24.x) / 2;
                  const hipMidY = (p23.y + p24.y) / 2;
                  rawTorsoH = Math.max(
                    rawSpan * 1.15,
                    Math.hypot(hipMidX - rawNeckX, hipMidY - rawNeckY) * 1.08
                  );
                }

                // Smooth tracking to eliminate jitter
                const sm = smoothedPoseRef.current;
                const alpha = 0.38;
                if (!sm.initialized) {
                  sm.neckX = rawNeckX;
                  sm.neckY = rawNeckY;
                  sm.shoulderSpan = rawSpan;
                  sm.angle = rawAngle;
                  sm.torsoHeight = rawTorsoH;
                  sm.initialized = true;
                } else {
                  sm.neckX += (rawNeckX - sm.neckX) * alpha;
                  sm.neckY += (rawNeckY - sm.neckY) * alpha;
                  sm.shoulderSpan += (rawSpan - sm.shoulderSpan) * alpha;
                  sm.angle += (rawAngle - sm.angle) * alpha;
                  sm.torsoHeight += (rawTorsoH - sm.torsoHeight) * alpha;
                }

                const {
                  atasan: curTop,
                  outer: curOuter,
                  aksesoris: curAcc,
                } = propsRef.current;

                if (sm.shoulderSpan > 28) {
                  ctx.save();
                  ctx.translate(sm.neckX, sm.neckY);
                  ctx.rotate(sm.angle);

                  if (curTop) {
                    drawInnerTopOverlay(
                      ctx,
                      patternCacheRef.current,
                      curTop,
                      sm.shoulderSpan,
                      sm.torsoHeight
                    );
                  }
                  if (curOuter) {
                    drawOuterOverlay(
                      ctx,
                      patternCacheRef.current,
                      curOuter,
                      sm.shoulderSpan,
                      sm.torsoHeight
                    );
                  }
                  ctx.restore();
                }

                // Optional Eyewear AR Overlay if Aksesoris is equipped
                if (curAcc && pose[2] && pose[5]) {
                  drawGlassesOverlay(
                    ctx,
                    curAcc,
                    mapPoint(pose[2]),
                    mapPoint(pose[5])
                  );
                }

                // CV Pose Landmarks Visualization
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
                  ];
                  ctx.strokeStyle = "#10B981";
                  ctx.lineWidth = 2.4;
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

                  for (const idx of [11, 12, 13, 14, 23, 24]) {
                    const lm = pose[idx];
                    if (lm && (lm.visibility ?? 1) > 0.3) {
                      const pt = mapPoint(lm);
                      ctx.beginPath();
                      ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
                      ctx.fillStyle = "#10B981";
                      ctx.fill();
                      ctx.lineWidth = 1.8;
                      ctx.strokeStyle = "#FFFFFF";
                      ctx.stroke();
                    }
                  }
                  ctx.restore();
                }
              }

              // ================= 2. HAND GESTURE DETECTION & CV LANDMARKS =================
              let openPalmNow = false;
              for (const hand of cachedHands) {
                if (isRaisedOpenPalm(hand)) {
                  openPalmNow = true;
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

              if (openPalmNow) {
                consecutivePalmFramesRef.current += 1;
                const now = Date.now();
                if (
                  consecutivePalmFramesRef.current >= 3 &&
                  now - lastGestureTsRef.current >= GESTURE_COOLDOWN_MS
                ) {
                  lastGestureTsRef.current = now;
                  consecutivePalmFramesRef.current = 0;
                  propsRef.current.onCycleNextOutfit();
                  setGestureCoolingDown(true);
                  setGestureBanner(
                    "✋ Gestur Terdeteksi! Berganti ke outfit berikutnya..."
                  );
                  setTimeout(() => {
                    setGestureCoolingDown(false);
                    setGestureBanner(
                      "Angkat telapak tangan terbuka ✋ untuk ganti outfit"
                    );
                  }, GESTURE_COOLDOWN_MS);
                }
              } else {
                consecutivePalmFramesRef.current = 0;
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
  }, [retryCount]);

  const handleCaptureSnapshot = useCallback(() => {
    const srcCanvas = canvasRef.current;
    if (!srcCanvas) return;

    const exportCanvas = document.createElement("canvas");
    exportCanvas.width = srcCanvas.width;
    exportCanvas.height = srcCanvas.height;
    const eCtx = exportCanvas.getContext("2d");
    if (!eCtx) return;

    eCtx.drawImage(srcCanvas, 0, 0);

    // Stamp sleek editorial HUD badge onto exported PNG
    const pad = 16;
    const badgeW = Math.min(exportCanvas.width - 32, 320);
    const badgeH = 54;
    eCtx.fillStyle = "rgba(15, 81, 50, 0.9)";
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
      `Skor Kecocokan S: ${outfitScore}/100 • AR Mirror`,
      pad + 14,
      exportCanvas.height - badgeH - pad + 41
    );

    const link = document.createElement("a");
    link.download = `wearwise-ar-mirror-${Date.now()}.png`;
    link.href = exportCanvas.toDataURL("image/png");
    link.click();
  }, [outfitTitle, outfitScore]);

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
        {/* Hidden raw webcam video element */}
        <video
          ref={videoRef}
          playsInline
          muted
          className="hidden"
          aria-hidden="true"
        />

        {/* Mirrored AR Output Canvas */}
        <canvas
          ref={canvasRef}
          className={`w-full h-full block ${
            status === "ready" ? "opacity-100" : "opacity-0"
          } transition-opacity duration-300`}
        />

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
            {/* Top-Left Mini HUD: Active Outfit & Score S */}
            <div className="pointer-events-none absolute top-3 left-3 max-w-[72%] sm:max-w-xs rounded-2xl bg-white/90 backdrop-blur-md border border-[#E2E8F0] p-3 shadow-md space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#0F5132]">
                  <Sparkles className="w-3 h-3 text-[#10B981]" />
                  {outfitIndexLabel}
                </span>
                <span className="px-2 py-0.5 rounded-lg bg-[#0F5132] text-white text-[11px] font-extrabold shrink-0">
                  S: {outfitScore}/100
                </span>
              </div>
              <p className="text-xs font-bold text-[#0F172A] truncate">
                {outfitTitle}
              </p>
              <p className="text-[10px] text-slate-600 truncate">
                {[atasan?.nama, outer?.nama].filter(Boolean).join(" + ") ||
                  "Pilih Atasan di Panel Kanan"}
              </p>
            </div>

            {/* Top-Right Pose Tracking Indicator */}
            <div className="pointer-events-none absolute top-3 right-3">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold backdrop-blur-md border shadow-xs ${
                  poseDetected
                    ? "bg-[#ECFDF5]/90 border-[#10B981]/50 text-[#0F5132]"
                    : "bg-amber-50/90 border-[#F59E0B]/50 text-amber-900"
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    poseDetected
                      ? "bg-[#10B981] animate-ping"
                      : "bg-[#F59E0B]"
                  }`}
                />
                {poseDetected ? "Bahu Terlacak" : "Posisikan Bahu di Kamera"}
              </span>
            </div>

            {/* Bottom Floating Gesture Status Pill */}
            <div className="pointer-events-none absolute bottom-3 inset-x-3 flex justify-center">
              <div
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-full backdrop-blur-md border text-xs font-semibold shadow-md transition-colors ${
                  gestureCoolingDown
                    ? "bg-[#0F5132]/95 border-[#10B981] text-white"
                    : "bg-white/90 border-[#E2E8F0] text-[#0F172A]"
                }`}
              >
                <Hand
                  className={`w-3.5 h-3.5 shrink-0 ${
                    gestureCoolingDown ? "text-[#F59E0B]" : "text-[#0F5132]"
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
