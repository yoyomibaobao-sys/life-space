"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";

type TurnstileOptions = {
  sitekey: string;
  action: string;
  theme: "auto";
  language: "auto";
  size?: "compact";
  appearance?: "interaction-only";
  callback: (token: string) => void;
  "expired-callback": () => void;
  "error-callback": () => void;
};

type TurnstileApi = {
  render: (container: HTMLElement, options: TurnstileOptions) => string;
  remove: (widgetId: string) => void;
  reset: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

type Props = {
  siteKey: string;
  action: "auth" | "register" | "resend";
  onTokenChange: (token: string | null) => void;
  resetKey: number;
  loadingText: string;
  errorText: string;
  compact?: boolean;
  interactionOnly?: boolean;
};

const SCRIPT_ID = "cloudflare-turnstile";
const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

// Share only the provider script. Each form still renders its own challenge.
export function prepareVerificationScript() {
  if (typeof window === "undefined" || window.turnstile) return;
  const existing = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
  if (existing) return existing;
  const script = document.createElement("script");
  script.id = SCRIPT_ID;
  script.src = SCRIPT_SRC;
  script.async = true;
  script.addEventListener("error", () => script.remove(), { once: true });
  document.head.appendChild(script);
  return script;
}

export default function TurnstileChallengeView({
  siteKey,
  action,
  onTokenChange,
  resetKey,
  loadingText,
  errorText,
  compact = false,
  interactionOnly = false,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenChangeRef = useRef(onTokenChange);
  const [scriptReady, setScriptReady] = useState(
    () => typeof window !== "undefined" && Boolean(window.turnstile),
  );
  const [scriptFailed, setScriptFailed] = useState(false);

  useEffect(() => {
    onTokenChangeRef.current = onTokenChange;
  }, [onTokenChange]);

  useEffect(() => {
    if (!siteKey) return;

    if (window.turnstile) {
      setScriptFailed(false);
      setScriptReady(true);
      return;
    }

    let script = prepareVerificationScript();
    let retry: ReturnType<typeof setTimeout> | undefined;
    const handleLoad = () => {
      setScriptFailed(false);
      setScriptReady(true);
    };
    const handleError = () => {
      if (retry === undefined) {
        retry = setTimeout(() => {
          if (window.turnstile) { handleLoad(); return; }
          script = prepareVerificationScript();
          script?.addEventListener("load", handleLoad);
          script?.addEventListener("error", handleError);
        }, 750);
        return;
      }
      setScriptFailed(true);
      setScriptReady(false);
      onTokenChangeRef.current(null);
    };

    script?.addEventListener("load", handleLoad);
    script?.addEventListener("error", handleError);

    if (window.turnstile) handleLoad();

    return () => {
      clearTimeout(retry);
      script?.removeEventListener("load", handleLoad);
      script?.removeEventListener("error", handleError);
    };
  }, [siteKey]);

  useEffect(() => {
    if (!siteKey || !scriptReady || !containerRef.current || !window.turnstile) {
      return;
    }

    const widgetId = window.turnstile.render(containerRef.current, {
      sitekey: siteKey,
      action,
      theme: "auto",
      language: "auto",
      ...(compact ? { size: "compact" as const } : {}),
      ...(interactionOnly ? { appearance: "interaction-only" as const } : {}),
      callback: (token) => onTokenChangeRef.current(token),
      "expired-callback": () => onTokenChangeRef.current(null),
      "error-callback": () => onTokenChangeRef.current(null),
    });

    widgetIdRef.current = widgetId;

    return () => {
      if (window.turnstile && widgetIdRef.current) {
        window.turnstile.remove(widgetIdRef.current);
      }
      widgetIdRef.current = null;
      onTokenChangeRef.current(null);
    };
  }, [action, scriptReady, siteKey, compact, interactionOnly]);

  useEffect(() => {
    if (resetKey === 0 || !window.turnstile || !widgetIdRef.current) return;

    window.turnstile.reset(widgetIdRef.current);
    onTokenChangeRef.current(null);
  }, [resetKey]);

  if (!siteKey) return null;

  return (
    <div style={interactionOnly ? { ...containerStyle, marginTop: 4, minHeight: 0 } : containerStyle}>
      <div ref={containerRef} />
      {!scriptReady && !scriptFailed ? (
        <p style={messageStyle}>{loadingText}</p>
      ) : null}
      {scriptFailed ? <p style={errorStyle}>{errorText}</p> : null}
    </div>
  );
}

const containerStyle: CSSProperties = {
  marginTop: 14,
  minHeight: 65,
  display: "grid",
  justifyItems: "center",
};

const messageStyle: CSSProperties = {
  margin: 0,
  color: "#667466",
  fontSize: 12,
  lineHeight: 1.5,
};

const errorStyle: CSSProperties = {
  ...messageStyle,
  color: "#8a4a4a",
};
