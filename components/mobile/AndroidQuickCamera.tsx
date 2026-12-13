"use client";

import { useEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from "react";
import UiIcon from "@/components/ui/UiIcon";
import { APP_STATUS_BAR_DARK, APP_STATUS_BAR_LIGHT, setAppStatusBarTheme } from "@/components/StatusBarTheme";

type CameraFocusPoint = { x: number; y: number };
type CameraFocusMode = "continuous" | "single-shot";
type CameraFocusTrack = {
  getCapabilities?: () => { focusMode?: string[] };
  getSettings?: () => { pointsOfInterest?: CameraFocusPoint[] };
  applyConstraints: (constraints: {
    advanced: Array<{ focusMode?: CameraFocusMode; pointsOfInterest?: CameraFocusPoint[] }>;
  }) => Promise<void>;
};

export default function AndroidQuickCamera({
  language,
  onCapture,
  onAlbum,
  onSkip,
  onCancel,
}: {
  language: "zh" | "en";
  onCapture: (file: File) => void | Promise<void>;
  onAlbum: () => void;
  onSkip: () => void;
  onCancel: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [capturing, setCapturing] = useState(false);
  const [focusPoint, setFocusPoint] = useState<CameraFocusPoint | null>(null);
  const [focusStatus, setFocusStatus] = useState<"focusing" | "applied" | "unsupported" | null>(null);
  const focusTrackRef = useRef<CameraFocusTrack | null>(null);
  const focusTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setAppStatusBarTheme(APP_STATUS_BAR_DARK);
    return () => setAppStatusBarTheme(APP_STATUS_BAR_LIGHT);
  }, []);

  useEffect(() => {
    let active = true;
    setReady(false);
    setError("");
    void navigator.mediaDevices?.getUserMedia({
      video: { facingMode: { ideal: "environment" } },
      audio: false,
    }).then((stream) => {
      if (!active) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        const focusTrack = videoTrack as unknown as CameraFocusTrack;
        focusTrackRef.current = focusTrack;
        const focusModes = focusTrack.getCapabilities?.().focusMode || [];
        if (focusModes.includes("continuous")) {
          // Ask the camera driver to keep autofocus active while the preview is moving.
          void focusTrack.applyConstraints({ advanced: [{ focusMode: "continuous" }] }).catch(() => undefined);
        }
      }
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        void videoRef.current.play().catch(() => undefined);
      }
    }).catch(() => {
      if (active) {
        setError(language === "zh"
          ? "无法打开摄像头，可使用相册或直接下一步。"
          : "Camera unavailable. Choose from album or continue without a photo.");
      }
    });
    return () => {
      active = false;
      if (focusTimerRef.current !== null) window.clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
      focusTrackRef.current = null;
      setFocusPoint(null);
      setFocusStatus(null);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, [language]);

  async function focusAt(event: ReactMouseEvent<HTMLDivElement>) {
    const video = videoRef.current;
    const track = focusTrackRef.current;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!video || !track || !ready || !video.videoWidth || !video.videoHeight || rect.width <= 0 || rect.height <= 0) return;

    // The preview uses object-fit: cover. Convert the tap from the visible crop
    // back to normalized sensor coordinates before sending it to the camera.
    const scale = Math.max(rect.width / video.videoWidth, rect.height / video.videoHeight);
    const renderedWidth = video.videoWidth * scale;
    const renderedHeight = video.videoHeight * scale;
    const cropLeft = (renderedWidth - rect.width) / 2;
    const cropTop = (renderedHeight - rect.height) / 2;
    const clamp = (value: number) => Math.max(0, Math.min(1, value));
    const sensorPoint = {
      x: clamp((event.clientX - rect.left + cropLeft) / renderedWidth),
      y: clamp((event.clientY - rect.top + cropTop) / renderedHeight),
    };
    setFocusPoint({
      x: clamp((event.clientX - rect.left) / rect.width),
      y: clamp((event.clientY - rect.top) / rect.height),
    });
    setFocusStatus("focusing");
    if (focusTimerRef.current !== null) window.clearTimeout(focusTimerRef.current);

    const modes = track.getCapabilities?.().focusMode || [];
    const supported = navigator.mediaDevices?.getSupportedConstraints?.() as (MediaTrackSupportedConstraints & { pointsOfInterest?: boolean }) | undefined;
    const focusMode: CameraFocusMode | null = modes.includes("single-shot")
      ? "single-shot"
      : modes.includes("continuous") ? "continuous" : null;

    try {
      if (supported?.pointsOfInterest !== true || !focusMode) throw new Error("tap_focus_unsupported");
      await track.applyConstraints({ advanced: [{ focusMode, pointsOfInterest: [sensorPoint] }] });
      const appliedPoints = track.getSettings?.().pointsOfInterest;
      const pointAccepted = Boolean(appliedPoints?.length && appliedPoints.some((point) =>
        Math.abs(point.x - sensorPoint.x) < 0.03 && Math.abs(point.y - sensorPoint.y) < 0.03
      ));
      setFocusStatus(pointAccepted ? "applied" : "unsupported");
      if (focusMode === "single-shot" && modes.includes("continuous")) {
        window.setTimeout(() => {
          void track.applyConstraints({ advanced: [{ focusMode: "continuous" }] }).catch(() => undefined);
        }, 1100);
      }
    } catch {
      setFocusStatus("unsupported");
    }

    focusTimerRef.current = window.setTimeout(() => {
      setFocusPoint(null);
      setFocusStatus(null);
      focusTimerRef.current = null;
    }, 1600);
  }

  async function capture() {
    const video = videoRef.current;
    if (!video || !ready || !video.videoWidth || !video.videoHeight || capturing) return;
    setCapturing(true);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("canvas");
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.9)
      );
      if (!blob) throw new Error("capture");
      await onCapture(new File([blob], `camera-${Date.now()}.jpg`, {
        type: "image/jpeg",
        lastModified: Date.now(),
      }));
    } catch {
      setError(language === "zh" ? "拍照失败，请重试。" : "Could not capture photo.");
    } finally {
      setCapturing(false);
    }
  }

  return (
    <section style={shellStyle} data-android-quick-camera="true">
      <div style={topBarStyle}>
        <button type="button" onClick={onCancel} style={topButtonStyle} aria-label={language === "zh" ? "返回" : "Back"}>
          <UiIcon name="arrow-left" size={22} />
        </button>
        <strong style={topTitleStyle}>{language === "zh" ? "拍照" : "Camera"}</strong>
        <span aria-hidden="true" />
      </div>

      <div style={previewStyle} onClick={(event) => void focusAt(event)} data-camera-tap-focus={focusStatus || "idle"}>
        <video
          ref={videoRef}
          playsInline
          muted
          onLoadedMetadata={() => { void videoRef.current?.play().catch(() => undefined); }}
          onPlaying={() => setReady(true)}
          style={{ ...videoStyle, visibility: ready ? "visible" : "hidden" }}
        />
        {focusPoint ? (
          <span
            aria-hidden="true"
            style={{
              position: "absolute",
              left: `${focusPoint.x * 100}%`,
              top: `${focusPoint.y * 100}%`,
              width: 58,
              height: 58,
              boxSizing: "border-box",
              border: `2px solid ${focusStatus === "unsupported" ? "#ef8c78" : "#f3e6a8"}`,
              borderRadius: 5,
              boxShadow: "0 0 0 1px rgba(0,0,0,.28)",
              transform: "translate(-50%, -50%)",
              pointerEvents: "none",
            }}
          />
        ) : null}
        {focusStatus === "unsupported" ? (
          <div role="status" style={focusHintStyle}>
            {language === "zh" ? "此设备不支持指定位置对焦，自动对焦仍会运行。" : "Tap-to-focus is unavailable on this camera; autofocus remains enabled."}
          </div>
        ) : null}
        {!ready ? (
          <div style={cameraStateStyle}>{error || (language === "zh" ? "正在打开摄像头…" : "Opening camera…")}</div>
        ) : null}
      </div>

      <div style={bottomBarStyle}>
        <button type="button" onClick={onAlbum} style={sideActionStyle} aria-label={language === "zh" ? "相册" : "Album"}>
          <UiIcon name="image" size={24} />
          <span>{language === "zh" ? "相册" : "Album"}</span>
        </button>
        <button
          type="button"
          onClick={() => void capture()}
          disabled={!ready || capturing || focusStatus === "focusing"}
          style={captureButtonStyle(!ready || capturing || focusStatus === "focusing")}
          aria-label={language === "zh" ? "拍照" : "Take photo"}
        >
          <span style={captureInnerStyle} />
        </button>
        <button type="button" onClick={onSkip} style={sideActionStyle}>
          <UiIcon name="arrow-right" size={24} />
          <span>{language === "zh" ? "跳过照片，下一步" : "Continue without photos"}</span>
        </button>
      </div>
    </section>
  );
}

const shellStyle: CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 1500,
  display: "grid",
  gridTemplateRows: "auto minmax(0, 1fr) auto",
  background: "#0d120d",
  color: "#fff",
};

const topBarStyle: CSSProperties = {
  minHeight: "calc(58px + var(--app-safe-area-top, env(safe-area-inset-top, 0px)))",
  padding: "calc(8px + var(--app-safe-area-top, env(safe-area-inset-top, 0px))) 14px 8px",
  display: "grid",
  gridTemplateColumns: "48px 1fr 64px",
  alignItems: "center",
  gap: 8,
  background: "#111811",
};

const topButtonStyle: CSSProperties = {
  width: 44,
  height: 40,
  border: 0,
  background: "transparent",
  color: "#fff",
  display: "grid",
  placeItems: "center",
};

const topTitleStyle: CSSProperties = {
  textAlign: "center",
  fontSize: 17,
  fontWeight: 800,
};

const previewStyle: CSSProperties = {
  position: "relative",
  minHeight: 0,
  overflow: "hidden",
  background: "#000",
};

const videoStyle: CSSProperties = {
  width: "100%",
  height: "100%",
  objectFit: "cover",
  display: "block",
};

const focusHintStyle: CSSProperties = {
  position: "absolute",
  left: 12,
  right: 12,
  bottom: 12,
  padding: "7px 10px",
  borderRadius: 8,
  background: "rgba(20, 24, 20, .78)",
  color: "#fff",
  fontSize: 12,
  lineHeight: 1.4,
  textAlign: "center",
  pointerEvents: "none",
};

const cameraStateStyle: CSSProperties = {
  position: "absolute",
  inset: 0,
  display: "grid",
  placeItems: "center",
  padding: 24,
  color: "#e8eee5",
  textAlign: "center",
  lineHeight: 1.6,
};

const bottomBarStyle: CSSProperties = {
  minHeight: "calc(116px + var(--app-safe-area-bottom, env(safe-area-inset-bottom, 0px)))",
  padding: "14px 22px calc(14px + var(--app-safe-area-bottom, env(safe-area-inset-bottom, 0px)))",
  display: "grid",
  gridTemplateColumns: "1fr 92px 1fr",
  alignItems: "center",
  gap: 14,
  background: "#111811",
};

const sideActionStyle: CSSProperties = {
  border: 0,
  background: "transparent",
  color: "#fff",
  display: "grid",
  justifyItems: "center",
  gap: 5,
  fontSize: 12,
};

function captureButtonStyle(disabled: boolean): CSSProperties {
  return {
    width: 78,
    height: 78,
    margin: "0 auto",
    borderRadius: 999,
    border: "4px solid #fff",
    background: "transparent",
    display: "grid",
    placeItems: "center",
    opacity: disabled ? 0.45 : 1,
  };
}

const captureInnerStyle: CSSProperties = {
  width: 60,
  height: 60,
  borderRadius: 999,
  background: "#fff",
};
