"use client";
import { Suspense, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { buildLoginHref, getCurrentInternalPath } from "@/lib/auth-return";
import ProfileFlowersContent from "@/components/profile/ProfileFlowersContent";

function WebFlowers() {
  const router = useRouter();
  const params = useSearchParams();
  const signIn = useCallback(() => router.push(buildLoginHref(getCurrentInternalPath())), [router]);
  return <ProfileFlowersContent defaultTab={params.get("tab") === "sent" ? "sent" : "received"} onSignedOut={signIn} />;
}

export default function ProfileFlowersPage() {
  const { t } = useLanguage();
  const helpfulT = t.profile.helpful_page;

  return (
    <Suspense
      fallback={
        <main style={{ maxWidth: 920, margin: "0 auto", padding: "24px 16px 48px" }}>
          <section style={{ background: "#fff", border: "1px solid #e7efe3", borderRadius: 20, padding: 24, boxShadow: "0 12px 28px rgba(32,56,24,0.06)" }}>
            <div style={{ fontSize: 13, color: "#6d7968" }}>{helpfulT.eyebrow}</div>
            <h1 style={{ margin: "6px 0 0", fontSize: 28, color: "#1f2a1f" }}>{helpfulT.title}</h1>
            <div style={{ marginTop: 18, color: "#6f7b69" }}>{t.archive.loading}</div>
          </section>
        </main>
      }
    >
      <WebFlowers />
    </Suspense>
  );
}

