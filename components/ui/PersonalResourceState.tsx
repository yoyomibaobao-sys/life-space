"use client";

import type { ReactNode } from "react";
import InternalLink from "@/components/navigation/InternalLink";
import { useLanguage } from "@/lib/i18n/useLanguage";

export function ResourceAccessNotice({ media = false }: { media?: boolean }) {
  const { language } = useLanguage();
  const zh = language === "zh";
  const message = media
    ? zh ? "Free 会员可以浏览媒体库。新建媒体条目需要 Plus 会员。" : "Free members can browse media. Creating media items requires Plus."
    : zh ? "Free 会员可在「发现」页浏览公开经验卡。新建和编辑经验卡需要 Plus 会员。" : "Free members can browse public experience cards in Discover. Creating or editing cards requires Plus.";
  return (
    <section style={{ margin: "10px 0", padding: "12px 14px", borderRadius: 12, background: "#edf4e9", color: "#405c3f", fontSize: 14, lineHeight: 1.55 }}>
      <p style={{ margin: "0 0 6px" }}>{message}</p>
      <InternalLink href="/membership/payment" style={{ color: "#35693d", fontWeight: 650, textDecoration: "underline", textUnderlineOffset: 3 }}>
        {zh ? "升级 Plus 会员" : "Upgrade to Plus"}
      </InternalLink>
    </section>
  );
}

export function ResourceEmptyState({ children }: { children: ReactNode }) {
  return (
    <section style={{ padding: "26px 14px", border: "1px solid #e0e8dd", borderRadius: 16, background: "#fff", color: "#697667", fontSize: 15, textAlign: "center" }}>
      {children}
    </section>
  );
}
