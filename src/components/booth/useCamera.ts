"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export type CameraError = "denied" | "busy" | "notfound" | "insecure" | "unsupported" | "unknown";
export type CameraState = {
  status: "off" | "starting" | "on" | "error";
  error: CameraError | null;
  stream: MediaStream | null;
  video: MediaStreamTrack | null;
  audio: MediaStreamTrack | null;
  micOn: boolean;
  micAvailable: boolean;
  facing: "user" | "environment";
};

const INITIAL: CameraState = { status: "off", error: null, stream: null, video: null, audio: null, micOn: false, micAvailable: false, facing: "user" };

function classify(e: unknown): CameraError {
  const name = (e as { name?: string })?.name ?? "";
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  if (name === "NotReadableError" || name === "AbortError" || name === "TrackStartError") return "busy";
  if (name === "NotFoundError" || name === "OverconstrainedError" || name === "DevicesNotFoundError") return "notfound";
  return "unknown";
}

const videoConstraints = (facing: "user" | "environment"): MediaTrackConstraints => ({
  facingMode: facing, width: { ideal: 1280 }, height: { ideal: 960 }, frameRate: { ideal: 30, max: 30 },
});

/** Local camera. Requested only from a user action. Voice starts muted; video works without a mic. */
export function useCamera() {
  const [state, setState] = useState<CameraState>(INITIAL);
  const ref = useRef(state);
  ref.current = state;

  const stopAll = useCallback(() => {
    ref.current.stream?.getTracks().forEach((t) => t.stop());
  }, []);

  const start = useCallback(async (facing: "user" | "environment" = ref.current.facing) => {
    if (!window.isSecureContext) { setState((s) => ({ ...s, status: "error", error: "insecure" })); return; }
    if (!navigator.mediaDevices?.getUserMedia) { setState((s) => ({ ...s, status: "error", error: "unsupported" })); return; }
    setState((s) => ({ ...s, status: "starting", error: null }));
    stopAll();
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints(facing), audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      // Mic declined or missing: video must still work.
      try { stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints(facing), audio: false }); }
      catch (e2) { setState((s) => ({ ...s, status: "error", error: classify(e2 ?? e), stream: null, video: null, audio: null })); return; }
    }
    const audio = stream.getAudioTracks()[0] ?? null;
    if (audio) audio.enabled = false; // voice starts muted
    const video = stream.getVideoTracks()[0] ?? null;
    video?.addEventListener("ended", () => setState((s) => (s.video === video ? { ...s, status: "error", error: "busy" } : s)));
    setState({ status: "on", error: null, stream, video, audio, micOn: false, micAvailable: Boolean(audio), facing });
  }, [stopAll]);

  const stop = useCallback(() => {
    stopAll();
    setState((s) => ({ ...INITIAL, facing: s.facing }));
  }, [stopAll]);

  const toggleMic = useCallback(() => {
    const a = ref.current.audio;
    if (!a) return;
    a.enabled = !a.enabled;
    setState((s) => ({ ...s, micOn: a.enabled }));
  }, []);

  const switchCamera = useCallback(() => {
    void start(ref.current.facing === "user" ? "environment" : "user");
  }, [start]);

  useEffect(() => () => { ref.current.stream?.getTracks().forEach((t) => t.stop()); }, []);

  return { ...state, start, stop, toggleMic, switchCamera };
}

export const CAMERA_ERROR_TEXT: Record<CameraError, { title: string; help: string }> = {
  denied: { title: "Camera permission is off", help: "Allow camera access in your browser’s site settings (the lock or camera icon by the address bar), then tap Try again." },
  busy: { title: "Your camera is busy", help: "Another app or tab may be using it. Close video calls or other camera apps, then tap Try again." },
  notfound: { title: "No camera found", help: "Connect a camera or switch to a device that has one." },
  insecure: { title: "Camera needs a secure connection", help: "Open Klikilig over https:// to use your camera." },
  unsupported: { title: "This browser can’t use the camera", help: "If you opened this inside Messenger or Instagram, choose “Open in browser”, or use Chrome or Safari." },
  unknown: { title: "We couldn’t start your camera", help: "Tap Try again. If it keeps failing, reload the page." },
};
