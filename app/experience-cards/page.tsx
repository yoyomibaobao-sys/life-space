"use client";

import PersonalSpaceWebWorkspace from "@/components/archive-ui/PersonalSpaceWebWorkspace";
import { useRouter } from "next/navigation";
import { buildLoginHref } from "@/lib/auth-return";
import { MyExperienceCardsContent } from "@/components/experience-card/MyExperienceCardsContent";

export default function MyExperienceCardsPage() {
  const router = useRouter();
  return <PersonalSpaceWebWorkspace active="experience">{(controls, query) => <MyExperienceCardsContent mineOnly embeddedSpace spaceControls={controls} searchQuery={query} onRequireLogin={() => router.replace(buildLoginHref("/experience-cards"))} />}</PersonalSpaceWebWorkspace>;
}
