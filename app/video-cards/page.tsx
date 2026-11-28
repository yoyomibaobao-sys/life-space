"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import MyVideoCardsContent from "@/components/video-card/MyVideoCardsContent";
import { buildLoginHref } from "@/lib/auth-return";

export default function MyVideoCardsPage() {
  const router = useRouter();
  const onRequireLogin = useCallback(() => router.replace(buildLoginHref("/video-cards")), [router]);
  return <MyVideoCardsContent showSpaceNavigation onRequireLogin={onRequireLogin} />;
}
