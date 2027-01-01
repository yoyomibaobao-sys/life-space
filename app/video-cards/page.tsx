"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import PersonalSpaceWebWorkspace from "@/components/archive-ui/PersonalSpaceWebWorkspace";
import MyVideoCardsContent from "@/components/video-card/MyVideoCardsContent";
import { buildLoginHref } from "@/lib/auth-return";

export default function MyVideoCardsPage() {
  const router = useRouter();
  const onRequireLogin = useCallback(() => router.replace(buildLoginHref("/video-cards")), [router]);
  return <PersonalSpaceWebWorkspace active="videos">{(controls, query, mediaSlots) => <MyVideoCardsContent mediaSlots={mediaSlots} embeddedSpace spaceControls={controls} searchQuery={query} onRequireLogin={onRequireLogin} />}</PersonalSpaceWebWorkspace>;
}
