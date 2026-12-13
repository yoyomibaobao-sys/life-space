"use client";

import { createContext } from "react";
import type { OfflineGuideDirectoryEntry } from "@/lib/offline-guide-directory";

export type PlantIndexProps = {
  offline?: boolean;
  offlineDirectory?: OfflineGuideDirectoryEntry[];
  offlineSignedIn?: boolean;
  cacheOwnerId?: string | null;
};

export const PlantDirectoryContext = createContext<PlantIndexProps>({});
