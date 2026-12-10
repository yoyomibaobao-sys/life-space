"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import MobilePageHeaderView from "@/components/mobile/MobilePageHeaderView";
import {
  getCurrentMobileRoute,
  getMobileSourceRoute,
  prepareMobileSourceReturn,
} from "@/lib/mobile-navigation";

export default function MobilePageHeader({
  title,
  titleText,
  fallbackHref,
  onBack,
  right,
  showBack = true,
  compact = false,
  ariaLabel,
}: {
  title: ReactNode;
  titleText?: string;
  fallbackHref: string;
  onBack?: () => void;
  right?: ReactNode;
  showBack?: boolean;
  compact?: boolean;
  ariaLabel?: string;
}) {
  const router = useRouter();

  function goBack() {
    const currentRoute = getCurrentMobileRoute();
    const destination = getMobileSourceRoute(currentRoute, fallbackHref);
    prepareMobileSourceReturn(currentRoute, destination);
    router.push(destination, { scroll: false });
  }

  return (
    <MobilePageHeaderView
      className="mobile-app-grid-only"
      title={title}
      titleText={titleText}
      right={right}
      showBack={showBack}
      compact={compact}
      ariaLabel={ariaLabel}
      onBack={onBack || goBack}
    />
  );
}
