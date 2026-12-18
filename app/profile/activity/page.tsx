"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/navigation/InternalLink";
import UiIcon from "@/components/ui/UiIcon";
import MobilePageHeader from "@/components/mobile/MobilePageHeader";
import MyActivityPanel from "@/components/profile/MyActivityPanel";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { supabase } from "@/lib/supabase";
import { buildLoginHref } from "@/lib/auth-return";

export default function MyActivityPage() {
  const router = useRouter();
  const { language, t } = useLanguage();
  const [ownerId, setOwnerId] = useState<string | null>(null);
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_, session) => {
      setOwnerId(session?.user.id || null);
      if (!session?.user) router.replace(buildLoginHref("/profile/activity"));
    });
    return () => subscription.unsubscribe();
  }, [router]);
  const title = language === "zh" ? "评论和留言" : "Comments & messages";
  return <main style={{ maxWidth: 1000, margin: "0 auto", padding: "12px 16px 48px" }}>
    <MobilePageHeader title={title} fallbackHref="/profile" ariaLabel={t.nav.back} />
    <Link className="mobile-app-desktop-only" href="/profile" style={{ color: "#547053", fontSize: 13, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 4 }}><UiIcon name="arrow-left" size={14} /> {language === "zh" ? "账户信息" : "Account information"}</Link>
    {ownerId ? <MyActivityPanel key={ownerId} ownerId={ownerId} /> : <p role="status">{t.profile.loading}</p>}
  </main>;
}
