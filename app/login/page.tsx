"use client";

import { authNotice } from "@/lib/user-notice";
import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import { supabase } from "@/lib/supabase";
import { syncSupabaseSessionCookie } from "@/lib/supabase-session-cookie";
import { buildAuthEmailRedirect } from "@/lib/auth-return";
import { useRouter } from "next/navigation";
import PasswordInput from "@/components/PasswordInput";
import AuthCaptcha, { AUTH_CAPTCHA_ENABLED } from "@/components/AuthCaptcha";
import { buildRegisterHref, getSafeReturnTo } from "@/lib/auth-return";
import { useIsNativeApp } from "@/lib/capacitor/useIsNativeApp";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { beginAndroidAuthLogin, completeAndroidAuthLogin, failAndroidAuthLogin } from "@/lib/android-auth-state";

function isNetworkError(message: string) {
  const text = message.toLowerCase();
  return [
    "failed to fetch",
    "fetch failed",
    "network request failed",
    "network error",
    "load failed",
  ].some((part) => text.includes(part));
}

function getLoginErrorMessage(
  message: string,
  language: string,
  copy: {
    invalid_credentials: string;
    email_not_confirmed: string;
    login_failed_prefix: string;
  }
) {
  const text = message.toLowerCase();

  if (text.includes("invalid login credentials")) {
    return copy.invalid_credentials;
  }

  if (text.includes("email not confirmed")) {
    return copy.email_not_confirmed;
  }

  return authNotice(message, language, "login");
}

export default function LoginPage() {
  const router = useRouter();
  const { t, language } = useLanguage();
  const isNativeApp = useIsNativeApp();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [lastSentTime, setLastSentTime] = useState(0);
  const [showLocalFallback, setShowLocalFallback] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaResetKey, setCaptchaResetKey] = useState(0);

  useEffect(() => {
    const savedEmail = localStorage.getItem("remember_email");
    if (savedEmail) {
      setEmail(savedEmail);
    }
  }, []);

  async function handleLogin(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setShowLocalFallback(false);

    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail || !password) {
      setMessage(t.auth.enter_email_password);
      return;
    }

    if (AUTH_CAPTCHA_ENABLED && !captchaToken) {
      setMessage(t.auth.captcha_required);
      return;
    }

    setLoading(true);
    setMessage("");

    let androidLoginStarted = false;
    let serverLoginSucceeded = false;

    try {
      if (isNativeApp) {
        beginAndroidAuthLogin();
        androidLoginStarted = true;
      }

      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
        options: { captchaToken: captchaToken || undefined },
      });

      if (error) {
        if (androidLoginStarted) {
          failAndroidAuthLogin();
          androidLoginStarted = false;
        }

        if (isNetworkError(error.message)) {
          setMessage(t.auth.network_local_fallback);
          setShowLocalFallback(true);
          return;
        }

        setMessage(getLoginErrorMessage(error.message, language, t.auth));
        return;
      }

      serverLoginSucceeded = true;
      if (!isNativeApp && data.session) {
        // Wait for the server-readable cookie copy before the first protected image request.
        await syncSupabaseSessionCookie(data.session);
      }
      if (isNativeApp) {
        await completeAndroidAuthLogin(data.user, data.session);
      }

      try {
        if (remember) {
          localStorage.setItem("remember_email", cleanEmail);
        } else {
          localStorage.removeItem("remember_email");
        }
      } catch {
        // Remembering an email is optional and must not block authentication.
      }

      const returnTo = getSafeReturnTo(
        new URLSearchParams(window.location.search).get("returnTo"),
      );
      router.replace(returnTo);
    } catch (error) {
      if (androidLoginStarted && !serverLoginSucceeded) {
        failAndroidAuthLogin();
      }

      if (isNativeApp && serverLoginSucceeded) {
        const detail = error instanceof Error ? error.message : String(error);
        setMessage(getLoginErrorMessage(detail, language, t.auth));
      } else {
        setMessage(t.auth.network_local_fallback);
        setShowLocalFallback(true);
      }
    } finally {
      setCaptchaResetKey((value) => value + 1);
      setLoading(false);
    }
  }

  async function handleResetPassword() {
    setShowLocalFallback(false);
    const now = Date.now();

    if (now - lastSentTime < 30000) {
      setMessage(t.auth.retry_after_30_seconds);
      return;
    }

    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail) {
      setMessage(t.auth.enter_email);
      return;
    }

    if (AUTH_CAPTCHA_ENABLED && !captchaToken) {
      setMessage(t.auth.captcha_required);
      return;
    }

    setLoading(true);
    setMessage("");

    try {
      const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: buildAuthEmailRedirect("recovery"),
        captchaToken: captchaToken || undefined,
      });

      if (error) {
        setMessage(authNotice(error.message, language, "send"));
        return;
      }

      setLastSentTime(now);
      setMessage(t.auth.reset_email_sent);
    } catch {
      setMessage(t.auth.network_error);
    } finally {
      setCaptchaResetKey((value) => value + 1);
      setLoading(false);
    }
  }

  return (
    <main
      className="auth-login-page"
      style={{
        padding: "20px 20px 28px",
        width: "100%",
        boxSizing: "border-box",
      }}
    >
      <div style={{ width: "100%", maxWidth: 360, margin: "0 auto" }}>
        <h1 style={{ margin: "0 0 14px", lineHeight: 1.2 }}>{t.auth.login_title}</h1>

        <form onSubmit={handleLogin}>
          <p style={{ margin: "0 0 6px" }}>{t.auth.email}</p>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t.auth.email_placeholder}
            autoComplete="email"
            autoCapitalize="none"
            inputMode="email"
            enterKeyHint="next"
            spellCheck={false}
            required
            style={{
              padding: "11px 12px",
              width: "100%",
              borderRadius: "10px",
              border: "1px solid #ccc",
              boxSizing: "border-box",
            }}
          />

          <p style={{ margin: "12px 0 6px" }}>{t.auth.password}</p>
          <PasswordInput
            value={password}
            onChange={setPassword}
            autoComplete="current-password"
            required
          />

          <div style={{ marginTop: 10, fontSize: 12 }}>
            <label style={{ cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                style={{ marginRight: 6 }}
              />
              {t.auth.remember_email}
            </label>
          </div>

          <AuthCaptcha
            action="auth"
            onTokenChange={setCaptchaToken}
            resetKey={captchaResetKey}
          />

          <button
            type="submit"
            disabled={loading}
            style={{
              width: "100%",
              padding: "12px",
              borderRadius: "6px",
              border: "none",
              background: "#4CAF50",
              color: "#fff",
              marginTop: 20,
              cursor: "pointer",
              opacity: loading ? 0.6 : 1,
            }}
          >
            {loading ? t.auth.processing : t.auth.login}
          </button>

          <button
            type="button"
            onClick={() => router.push(buildRegisterHref(getSafeReturnTo(new URLSearchParams(window.location.search).get("returnTo"))))}
            disabled={loading}
            style={{
              width: "100%",
              padding: "12px",
              borderRadius: "6px",
              border: "1px solid #ddd",
              background: "#fafafa",
              marginTop: 10,
              cursor: "pointer",
              color: "#333",
              fontWeight: 500,
            }}
          >
            {t.auth.register_account}
          </button>

          <div
            onClick={handleResetPassword}
            style={{
              marginTop: 12,
              fontSize: 12,
              color: "#4CAF50",
              cursor: "pointer",
              textAlign: "right",
            }}
          >
            {t.auth.forgot_password}
          </div>
        </form>

        {message && (
          <div
            style={{
              marginTop: 20,
              padding: 12,
              background: "#f5f5f5",
              borderRadius: 6,
              fontSize: 14,
              lineHeight: 1.6,
            }}
          >
            {message}
          </div>
        )}

        {showLocalFallback ? (
          <button
            type="button"
            onClick={() => router.push("/local/archive")}
            disabled={loading}
            style={{
              width: "100%",
              padding: "12px",
              borderRadius: "6px",
              border: "1px solid #dfe8da",
              background: "#f6faf3",
              marginTop: 10,
              cursor: "pointer",
              color: "#496b3f",
              fontWeight: 500,
            }}
          >
            {t.auth.local_first}
          </button>
        ) : null}

        <div style={loginLinkRowStyle}>
          <Link href="/" style={loginTextLinkStyle}>
            {t.local_mode.home}
          </Link>
          {isNativeApp === false ? (
            <Link href="/download/android" style={loginDownloadLinkStyle}>
              {t.home.download_android}
            </Link>
          ) : null}
        </div>
      </div>
    </main>
  );
}

const loginLinkRowStyle: CSSProperties = {
  marginTop: 16,
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 12,
  flexWrap: "wrap",
};

const loginTextLinkStyle: CSSProperties = {
  color: "#647060",
  fontSize: 13,
  fontWeight: 700,
  textDecoration: "none",
};

const loginDownloadLinkStyle: CSSProperties = {
  ...loginTextLinkStyle,
  color: "#356b34",
  textDecoration: "underline",
  textUnderlineOffset: 3,
};
