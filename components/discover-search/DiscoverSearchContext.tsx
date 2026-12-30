"use client";

import { createContext } from "react";
import type { DiscoveryProjectFeedItem } from "@/lib/discover-project-types";

export type SearchNavigation = {
  offlineContent?: import("react").ReactNode;
  onBack?: () => void;
  onOpenProject?: (item: DiscoveryProjectFeedItem) => void;
  initialSearch?: string;
};

export const DiscoverSearchContext = createContext<SearchNavigation>({});
