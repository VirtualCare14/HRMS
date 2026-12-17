import * as faceapi from "@vladmandic/face-api";

let modelsLoaded = false;
let modelsLoadingPromise: Promise<void> | null = null;

export type LivenessChallenge = "BLINK" | "TURN_LEFT" | "TURN_RIGHT" | "SMILE";

export interface FrameAnalysis {
  faceCount: number;
  aligned: boolean;
  warningTone: "ok" | "amber" | "red";
  statusMessage: string;
  ear: number | null;
  yawRatio: number | null;
  smileRatio: number | null;
  luminance: number;
  landmarkSignature: number[] | null;
}

export async function ensureFaceModelsLoaded(): Promise<void> {
  if (modelsLoaded) return;
  if (modelsLoadingPromise) return modelsLoadingPromise;

  modelsLoadingPromise = (async () => {
    const modelUrl = "/models";
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(modelUrl),
      faceapi.nets.faceLandmark68Net.loadFromUri(modelUrl),
      faceapi.nets.faceRecognitionNet.loadFromUri(modelUrl),
    ]);
    modelsLoaded = true;
  })();

  try {
    await modelsLoadingPromise;
  } catch (err) {
    modelsLoadingPromise = null;
    throw err;
  }
}

function dist(a: faceapi.Point, b: faceapi.Point): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

function computeEar(eye: faceapi.Point[]): number {
  if (eye.length < 6) return 0.3;
  const v1 = dist(eye[1], eye[5]);
  const v2 = dist(eye[2], eye[4]);
  const h = dist(eye[0], eye[3]);
  return h > 0 ? (v1 + v2) / (2 * h) : 0.3;
}

export type FaceInputSource = HTMLVideoElement | HTMLImageElement;

function getSourceDimensions(source: FaceInputSource): { width: number; height: number } {
  if (source instanceof HTMLVideoElement) {
    return { width: source.videoWidth || 640, height: source.videoHeight || 480 };
  }
  return { width: source.naturalWidth || 640, height: source.naturalHeight || 480 };
}

export function measureVideoLuminance(
  source: FaceInputSource,
  scratchCanvas: HTMLCanvasElement
): number {
  const w = 64;
  const h = 48;
  scratchCanvas.width = w;
  scratchCanvas.height = h;
  const ctx = scratchCanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return 128;
  ctx.drawImage(source, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  let sum = 0;
  const pixels = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  }
  return pixels > 0 ? sum / pixels : 128;
}

export async function analyzeVideoFrame(
  source: FaceInputSource,
  scratchCanvas: HTMLCanvasElement
): Promise<FrameAnalysis> {
  const luminance = measureVideoLuminance(source, scratchCanvas);
  if (luminance < 40) {
    return {
      faceCount: 0,
      aligned: false,
      warningTone: "amber",
      statusMessage: "Too dark — move to a well-lit area",
      ear: null,
      yawRatio: null,
      smileRatio: null,
      luminance,
      landmarkSignature: null,
    };
  }
  if (luminance > 235) {
    return {
      faceCount: 0,
      aligned: false,
      warningTone: "amber",
      statusMessage: "Overexposed / glare detected — avoid direct backlight",
      ear: null,
      yawRatio: null,
      smileRatio: null,
      luminance,
      landmarkSignature: null,
    };
  }

  const detections = await faceapi
    .detectAllFaces(
      source,
      new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 })
    )
    .withFaceLandmarks();

  if (detections.length === 0) {
    return {
      faceCount: 0,
      aligned: false,
      warningTone: "amber",
      statusMessage: "No face detected — look straight into the camera",
      ear: null,
      yawRatio: null,
      smileRatio: null,
      luminance,
      landmarkSignature: null,
    };
  }

  if (detections.length > 1) {
    return {
      faceCount: detections.length,
      aligned: false,
      warningTone: "red",
      statusMessage: "Multiple faces detected — only one person allowed in frame",
      ear: null,
      yawRatio: null,
      smileRatio: null,
      luminance,
      landmarkSignature: null,
    };
  }

  const det = detections[0];
  const box = det.detection.box;
  const { width: vw, height: vh } = getSourceDimensions(source);

  const widthRatio = box.width / vw;
  if (widthRatio < 0.22) {
    return {
      faceCount: 1,
      aligned: false,
      warningTone: "amber",
      statusMessage: "Move closer so your face fills the oval guide",
      ear: null,
      yawRatio: null,
      smileRatio: null,
      luminance,
      landmarkSignature: null,
    };
  }

  const centerX = (box.x + box.width / 2) / vw;
  const centerY = (box.y + box.height / 2) / vh;
  if (Math.abs(centerX - 0.5) > 0.22 || Math.abs(centerY - 0.5) > 0.25) {
    return {
      faceCount: 1,
      aligned: false,
      warningTone: "amber",
      statusMessage: "Center your face inside the oval guide",
      ear: null,
      yawRatio: null,
      smileRatio: null,
      luminance,
      landmarkSignature: null,
    };
  }

  const lm = det.landmarks;
  const leftEye = lm.getLeftEye();
  const rightEye = lm.getRightEye();
  const jaw = lm.getJawOutline();
  const nose = lm.getNose();
  const mouth = lm.getMouth();

  const ear = (computeEar(leftEye) + computeEar(rightEye)) / 2;

  const leftCheek = jaw[2];
  const rightCheek = jaw[14];
  const noseTip = nose[3];
  const jawSpan = rightCheek.x - leftCheek.x;
  const yawRatio = jawSpan > 1 ? (noseTip.x - leftCheek.x) / jawSpan : 0.5;

  const mouthWidth = dist(mouth[0], mouth[6]);
  const smileRatio = jawSpan > 1 ? mouthWidth / jawSpan : 0.35;

  // Compact normalized landmark signature for temporal frozen-frame detection
  const landmarkSignature = [
    noseTip.x / vw,
    noseTip.y / vh,
    leftEye[0].x / vw,
    rightEye[3].x / vw,
    mouth[0].y / vh,
  ];

  return {
    faceCount: 1,
    aligned: true,
    warningTone: "ok",
    statusMessage: "Face aligned",
    ear,
    yawRatio,
    smileRatio,
    luminance,
    landmarkSignature,
  };
}

export async function extractFaceDescriptor(
  source: FaceInputSource
): Promise<{ descriptor: number[]; thumbnailDataUrl: string } | null> {
  const det = await faceapi
    .detectSingleFace(
      source,
      new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.55 })
    )
    .withFaceLandmarks()
    .withFaceDescriptor();

  if (!det) return null;

  const { width: vw, height: vh } = getSourceDimensions(source);
  // Capture a compact 160x160 thumbnail for optional admin audit
  const thumb = document.createElement("canvas");
  thumb.width = 160;
  thumb.height = 160;
  const ctx = thumb.getContext("2d");
  let thumbnailDataUrl = "";
  if (ctx) {
    const size = Math.min(vw, vh);
    const sx = (vw - size) / 2;
    const sy = (vh - size) / 2;
    ctx.drawImage(source, sx, sy, size, size, 0, 0, 160, 160);
    thumbnailDataUrl = thumb.toDataURL("image/jpeg", 0.7);
  }

  return {
    descriptor: Array.from(det.descriptor),
    thumbnailDataUrl,
  };
}

export function isStaticLandmarkSequence(history: number[][]): boolean {
  if (history.length < 12) return false;
  const recent = history.slice(-12);
  let totalDelta = 0;
  for (let i = 1; i < recent.length; i++) {
    for (let j = 0; j < recent[i].length; j++) {
      totalDelta += Math.abs(recent[i][j] - recent[i - 1][j]);
    }
  }
  const avgDelta = totalDelta / (recent.length - 1);
  // Real live human webcams exhibit micro-movements (> 0.00025); static photos are near-zero
  return avgDelta < 0.00018;
}

export function challengeLabel(c: LivenessChallenge): string {
  switch (c) {
    case "BLINK":
      return "Blink naturally once";
    case "TURN_LEFT":
      return "Turn your head slightly left";
    case "TURN_RIGHT":
      return "Turn your head slightly right";
    case "SMILE":
      return "Smile naturally";
  }
}
