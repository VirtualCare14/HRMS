import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Camera, CheckCircle2, RefreshCw, ShieldCheck, Video, X } from "lucide-react";
import { useAuth } from "../../context/AuthContext.tsx";
import {
  analyzeVideoFrame,
  challengeLabel,
  ensureFaceModelsLoaded,
  extractFaceDescriptor,
  isStaticLandmarkSequence,
  type FaceInputSource,
  type LivenessChallenge,
} from "../../lib/faceEngine.ts";

interface CameraOption {
  value: string;
  label: string;
  type: "WEBCAM" | "ONVIF_RTSP";
  deviceId?: string;
  cameraId?: number;
}

interface FaceCaptureModalProps {
  open: boolean;
  mode: "ENROLL" | "CHECK_IN" | "CHECK_OUT";
  targetEmployeeId?: number;
  targetEmployeeName?: string;
  kioskMode?: boolean;
  onClose: () => void;
  onSuccess: (result: {
    message: string;
    matchScore?: number;
    employeeName?: string;
    record?: any;
  }) => void;
  onError?: (msg: string) => void;
}

export const FaceCaptureModal: React.FC<FaceCaptureModalProps> = ({
  open,
  mode,
  targetEmployeeId,
  targetEmployeeName,
  kioskMode: initialKiosk = false,
  onClose,
  onSuccess,
  onError,
}) => {
  const { apiFetch, getAccessToken, user, hasPermission } = useAuth();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const scratchCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const activeRef = useRef(false);

  const canUseKiosk =
    mode !== "ENROLL" &&
    (hasPermission("attendance", "create") ||
      hasPermission("employees", "update") ||
      Boolean(user?.isPlatformAdmin) ||
      user?.roleSlug === "org_owner");

  const [kioskEnabled, setKioskEnabled] = useState(
    Boolean(initialKiosk || (mode !== "ENROLL" && !user?.employeeId && canUseKiosk))
  );

  const [cameraOptions, setCameraOptions] = useState<CameraOption[]>([
    { value: "webcam:default", label: "Default Webcam", type: "WEBCAM" },
  ]);
  const [selectedCamera, setSelectedCamera] = useState<string>("webcam:default");
  const [streamUrl, setStreamUrl] = useState<string | null>(null);

  const [stage, setStage] = useState<
    "loading" | "liveness" | "verifying" | "success" | "error"
  >("loading");
  const [tone, setTone] = useState<"ok" | "amber" | "red">("amber");
  const [statusText, setStatusText] = useState("Initializing camera & AI models...");
  const [challenges, setChallenges] = useState<LivenessChallenge[]>([]);
  const [stepIdx, setStepIdx] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [matchResult, setMatchResult] = useState<{
    score?: number;
    time?: string;
    employeeName?: string;
  } | null>(null);

  useEffect(() => {
    setKioskEnabled(
      Boolean(initialKiosk || (mode !== "ENROLL" && !user?.employeeId && canUseKiosk))
    );
  }, [canUseKiosk, initialKiosk, mode, open, user?.employeeId]);

  const loadCameraSources = useCallback(async () => {
    const opts: CameraOption[] = [];
    try {
      if (navigator.mediaDevices?.enumerateDevices) {
        const devs = await navigator.mediaDevices.enumerateDevices();
        const videoInputs = devs.filter((d) => d.kind === "videoinput");
        videoInputs.forEach((d, idx) => {
          opts.push({
            value: `webcam:${d.deviceId || idx}`,
            label: d.label || `Local / USB Camera #${idx + 1}`,
            type: "WEBCAM",
            deviceId: d.deviceId || undefined,
          });
        });
      }
    } catch {
      // ignore enumerateDevices errors
    }

    if (opts.length === 0) {
      opts.push({ value: "webcam:default", label: "Default Webcam", type: "WEBCAM" });
    }

    try {
      const res = await apiFetch<{ cameras: Array<{ id: number; name: string; cameraType: string }> }>(
        "/api/attendance/face/cameras"
      );
      (res.cameras || []).forEach((c) => {
        opts.push({
          value: `ip:${c.id}`,
          label: `${c.name} (ONVIF/RTSP)`,
          type: "ONVIF_RTSP",
          cameraId: c.id,
        });
      });
    } catch {
      // ignore if cameras endpoint unavailable
    }

    setCameraOptions(opts);
    setSelectedCamera((prev) => (opts.some((o) => o.value === prev) ? prev : opts[0].value));
  }, [apiFetch]);

  const stopCamera = useCallback(() => {
    activeRef.current = false;
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setStreamUrl(null);
  }, []);

  const startSession = useCallback(async () => {
    stopCamera();
    setStage("loading");
    setErrorMsg(null);
    setMatchResult(null);
    setStepIdx(0);
    setTone("amber");
    setStatusText("Loading face recognition & anti-spoofing models...");

    try {
      await ensureFaceModelsLoaded();

      const activeOpt =
        cameraOptions.find((c) => c.value === selectedCamera) || cameraOptions[0];

      if (activeOpt?.type === "ONVIF_RTSP" && activeOpt.cameraId) {
        const token = await getAccessToken();
        const url = `/api/attendance/face/stream/${activeOpt.cameraId}?token=${encodeURIComponent(
          token || ""
        )}&t=${Date.now()}`;
        setStreamUrl(url);
      } else {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("Camera access is not supported in this browser.");
        }
        const videoConstraints: MediaTrackConstraints = activeOpt?.deviceId
          ? { deviceId: { exact: activeOpt.deviceId }, width: { ideal: 640 }, height: { ideal: 480 } }
          : { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } };

        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: false,
        });
        streamRef.current = stream;

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
      }

      setStatusText("Requesting live liveness challenge...");
      const ch = await apiFetch<{
        challengeId: string;
        nonce: string;
        expiresAt: number;
        challenges: LivenessChallenge[];
      }>("/api/attendance/face/challenge", {
        method: "POST",
        body: JSON.stringify({
          actionType: mode,
          employeeId: targetEmployeeId,
          kioskMode: kioskEnabled,
        }),
      });

      setChallenges(ch.challenges);
      setStage("liveness");
      activeRef.current = true;

      if (!scratchCanvasRef.current) {
        scratchCanvasRef.current = document.createElement("canvas");
      }

      let currentStep = 0;
      let blinkDropped = false;
      let baselineSmile: number | null = null;
      const landmarkHistory: number[][] = [];
      const challengeStart = Date.now();
      let lastCheckAt = 0;

      const tick = async () => {
        if (!activeRef.current || !scratchCanvasRef.current) return;

        const sourceEl: FaceInputSource | null =
          activeOpt?.type === "ONVIF_RTSP" ? imgRef.current : videoRef.current;
        if (!sourceEl) {
          rafRef.current = requestAnimationFrame(tick);
          return;
        }

        const now = Date.now();
        if (now - challengeStart > 24_000) {
          stopCamera();
          const msg = "Liveness check timed out. Please retry in good lighting.";
          setStage("error");
          setTone("red");
          setErrorMsg(msg);
          onError?.(msg);
          return;
        }

        if (now - lastCheckAt < 140) {
          rafRef.current = requestAnimationFrame(tick);
          return;
        }
        lastCheckAt = now;

        const isReady =
          sourceEl instanceof HTMLVideoElement
            ? sourceEl.readyState >= 2
            : sourceEl.complete && sourceEl.naturalWidth > 0;

        if (!isReady) {
          rafRef.current = requestAnimationFrame(tick);
          return;
        }

        const analysis = await analyzeVideoFrame(sourceEl, scratchCanvasRef.current);
        setTone(analysis.warningTone);

        if (!analysis.aligned) {
          setStatusText(analysis.statusMessage);
          rafRef.current = requestAnimationFrame(tick);
          return;
        }

        if (analysis.landmarkSignature) {
          landmarkHistory.push(analysis.landmarkSignature);
          if (isStaticLandmarkSequence(landmarkHistory)) {
            setTone("red");
            setStatusText("Static photo suspected — natural live movement required");
            rafRef.current = requestAnimationFrame(tick);
            return;
          }
        }

        const activeChallenge = ch.challenges[currentStep];
        setStatusText(
          `Step ${currentStep + 1}/${ch.challenges.length}: ${challengeLabel(activeChallenge)}`
        );

        let completed = false;
        if (activeChallenge === "BLINK" && analysis.ear !== null) {
          if (analysis.ear < 0.23) {
            blinkDropped = true;
          } else if (blinkDropped && analysis.ear > 0.25) {
            completed = true;
            blinkDropped = false;
          }
        } else if (activeChallenge === "TURN_LEFT" && analysis.yawRatio !== null) {
          if (analysis.yawRatio > 0.61 || analysis.yawRatio < 0.39) {
            completed = true;
          }
        } else if (activeChallenge === "TURN_RIGHT" && analysis.yawRatio !== null) {
          if (analysis.yawRatio < 0.39 || analysis.yawRatio > 0.61) {
            completed = true;
          }
        } else if (activeChallenge === "SMILE" && analysis.smileRatio !== null) {
          if (baselineSmile === null) {
            baselineSmile = analysis.smileRatio;
          } else if (analysis.smileRatio - baselineSmile > 0.045 || analysis.smileRatio > 0.44) {
            completed = true;
          }
        }

        if (completed) {
          currentStep += 1;
          setStepIdx(currentStep);
          baselineSmile = null;
          if (currentStep >= ch.challenges.length) {
            activeRef.current = false;
            setStage("verifying");
            setTone("ok");
            setStatusText("Liveness passed — extracting & verifying face descriptor...");

            const extracted = await extractFaceDescriptor(sourceEl);
            stopCamera();

            if (!extracted) {
              const msg = "Could not capture a clear face descriptor. Please retry.";
              setStage("error");
              setTone("red");
              setErrorMsg(msg);
              onError?.(msg);
              return;
            }

            if (mode === "ENROLL") {
              await apiFetch("/api/attendance/face/enroll", {
                method: "POST",
                body: JSON.stringify({
                  challengeId: ch.challengeId,
                  nonce: ch.nonce,
                  employeeId: targetEmployeeId,
                  faceDescriptor: extracted.descriptor,
                  livenessPassed: true,
                  livenessChallenges: ch.challenges,
                  referenceImageUrl: extracted.thumbnailDataUrl,
                }),
              });
              setStage("success");
              onSuccess({ message: "Face profile enrolled successfully." });
            } else {
              const resp = await apiFetch<{
                verified: boolean;
                employeeName?: string;
                matchScore: number;
                record: any;
              }>("/api/attendance/face/verify-punch", {
                method: "POST",
                body: JSON.stringify({
                  challengeId: ch.challengeId,
                  nonce: ch.nonce,
                  actionType: mode,
                  employeeId: targetEmployeeId,
                  kioskMode: kioskEnabled,
                  faceDescriptor: extracted.descriptor,
                  livenessPassed: true,
                  livenessChallenges: ch.challenges,
                  deviceInfo: `${activeOpt?.label || "Web Camera"} (${navigator.userAgent.slice(0, 80)})`,
                }),
              });
              const punchTime =
                mode === "CHECK_IN" ? resp.record?.firstIn : resp.record?.lastOut;
              setMatchResult({
                score: resp.matchScore,
                time: punchTime,
                employeeName: resp.employeeName,
              });
              setStage("success");
              const who = resp.employeeName ? `${resp.employeeName} — ` : "";
              onSuccess({
                message:
                  mode === "CHECK_IN"
                    ? `${who}Face verified! Checked in at ${punchTime}.`
                    : `${who}Face verified! Checked out at ${punchTime}.`,
                matchScore: resp.matchScore,
                employeeName: resp.employeeName,
                record: resp.record,
              });
            }
            return;
          }
        }

        rafRef.current = requestAnimationFrame(tick);
      };

      rafRef.current = requestAnimationFrame(tick);
    } catch (err: any) {
      stopCamera();
      const msg = err?.message || "Face verification failed.";
      setStage("error");
      setTone("red");
      setErrorMsg(msg);
      onError?.(msg);
    }
  }, [
    apiFetch,
    cameraOptions,
    getAccessToken,
    kioskEnabled,
    mode,
    onError,
    onSuccess,
    selectedCamera,
    stopCamera,
    targetEmployeeId,
  ]);

  useEffect(() => {
    if (open) {
      loadCameraSources();
    }
  }, [open, loadCameraSources]);

  useEffect(() => {
    if (open) {
      startSession();
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [open, selectedCamera, kioskEnabled, startSession, stopCamera]);

  if (!open) return null;

  const ringClass =
    tone === "ok"
      ? "border-emerald-400 shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]"
      : tone === "red"
      ? "border-rose-500 shadow-[0_0_0_9999px_rgba(15,23,42,0.55)]"
      : "border-amber-400 shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]";

  const title =
    mode === "ENROLL"
      ? targetEmployeeName
        ? `Enroll Face — ${targetEmployeeName}`
        : "Enroll Your Face Profile"
      : kioskEnabled
      ? `Kiosk Face ${mode === "CHECK_IN" ? "Check-In" : "Check-Out"}`
      : mode === "CHECK_IN"
      ? "Face Verification Check-In"
      : "Face Verification Check-Out";

  const isIpStream = Boolean(streamUrl);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
      <div className="bg-surface border border-border-subtle rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
        <div className="px-5 py-3.5 border-b border-border-subtle flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-primary" />
            <h3 className="text-sm font-semibold text-ink">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-subtle"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3.5">
          {/* Camera Source Selector & Kiosk Toggle */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex-1 min-w-[180px] flex items-center gap-2 px-2.5 py-1.5 bg-surface-subtle border border-border-subtle rounded-lg">
              <Video className="w-3.5 h-3.5 text-ink-muted shrink-0" />
              <select
                value={selectedCamera}
                onChange={(e) => setSelectedCamera(e.target.value)}
                className="w-full bg-transparent text-xs text-ink focus:outline-none"
              >
                {cameraOptions.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            {canUseKiosk && (
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border-subtle bg-surface-subtle text-[11px] font-medium text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={kioskEnabled}
                  onChange={(e) => setKioskEnabled(e.target.checked)}
                  className="rounded border-stone-300"
                />
                <span>Kiosk Auto-ID</span>
              </label>
            )}
          </div>

          <div className="relative rounded-xl overflow-hidden bg-slate-950 aspect-[4/3] flex items-center justify-center">
            {isIpStream ? (
              <img
                ref={imgRef}
                src={streamUrl || undefined}
                crossOrigin="anonymous"
                alt="ONVIF IP Camera Stream"
                onError={() => {
                  stopCamera();
                  const msg =
                    "Unable to load ONVIF/RTSP stream. Verify camera RTSP URL and ensure FFmpeg is installed on the server.";
                  setStage("error");
                  setTone("red");
                  setErrorMsg(msg);
                  onError?.(msg);
                }}
                className="w-full h-full object-cover"
              />
            ) : (
              <video
                ref={videoRef}
                muted
                playsInline
                className="w-full h-full object-cover scale-x-[-1]"
              />
            )}

            {/* Oval Alignment Guide */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div
                className={`w-44 h-56 rounded-[50%] border-2 transition-colors duration-200 ${ringClass}`}
              />
            </div>

            {stage === "success" && (
              <div className="absolute inset-0 bg-emerald-950/85 flex flex-col items-center justify-center text-white p-4 text-center">
                <CheckCircle2 className="w-10 h-10 text-emerald-400 mb-2" />
                <div className="text-sm font-semibold">
                  {mode === "ENROLL"
                    ? "Face Enrolled"
                    : matchResult?.employeeName
                    ? `${matchResult.employeeName} — Verified`
                    : "Attendance Recorded"}
                </div>
                {matchResult?.time && (
                  <div className="text-xs text-emerald-200 mt-1">
                    Time: {matchResult.time} · Match:{" "}
                    {((matchResult.score || 0) * 100).toFixed(1)}%
                  </div>
                )}
              </div>
            )}

            {stage === "error" && (
              <div className="absolute inset-0 bg-slate-950/85 flex flex-col items-center justify-center text-white p-4 text-center">
                <AlertTriangle className="w-9 h-9 text-rose-400 mb-2" />
                <div className="text-xs text-rose-200 max-w-xs">{errorMsg}</div>
              </div>
            )}
          </div>

          {/* Live Status & Challenge Progress */}
          <div className="space-y-2">
            <div
              className={`px-3 py-2 rounded-lg text-xs font-medium flex items-center gap-2 border ${
                stage === "error"
                  ? "bg-rose-50 border-rose-200 text-rose-800"
                  : tone === "ok"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                  : tone === "red"
                  ? "bg-rose-50 border-rose-200 text-rose-800"
                  : "bg-amber-50 border-amber-200 text-amber-800"
              }`}
            >
              <Camera className="w-3.5 h-3.5 shrink-0" />
              <span>{stage === "error" ? errorMsg : statusText}</span>
            </div>

            {challenges.length > 0 && stage === "liveness" && (
              <div className="flex items-center gap-2">
                {challenges.map((c, idx) => (
                  <div
                    key={`${c}-${idx}`}
                    className={`flex-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border text-center ${
                      idx < stepIdx
                        ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                        : idx === stepIdx
                        ? "bg-orange-50 border-orange-300 text-orange-800"
                        : "bg-surface-subtle border-border-subtle text-ink-muted"
                    }`}
                  >
                    {idx < stepIdx ? "✓ " : `${idx + 1}. `}
                    {challengeLabel(c)}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            {stage === "error" && (
              <button
                type="button"
                onClick={startSession}
                className="px-3.5 py-2 text-xs font-medium rounded-lg bg-primary text-white hover:brightness-110 inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry Verification
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-border-subtle text-ink hover:bg-surface-subtle"
            >
              {stage === "success" ? "Done" : "Cancel"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
