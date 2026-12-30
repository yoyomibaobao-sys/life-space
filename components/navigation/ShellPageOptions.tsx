"use client";

import { createContext, useContext, type ReactNode } from "react";

type Options = {
  feedNotice?: ReactNode;
  feedPending?: boolean;
  rememberMarketTitle?: (id: string, title: string) => void;
  guestActions?: ReactNode;
  prepare?: boolean;
  visible?: boolean;
  verifiedUserId?: string | null;
  detailPreview?: { title: string; cover?: string | null };
  cacheOwner?: string | null;
  onReconnect?: () => void;
};

// Keep shell-only controls outside Next's route props.
const OptionsContext = createContext<Options>({});
export function useShellPageOptions() {
  return useContext(OptionsContext);
}

export function ShellPageOptions({ children, ...options }: Options & { children: ReactNode }) {
  return <OptionsContext.Provider value={options}>{children}</OptionsContext.Provider>;
}
