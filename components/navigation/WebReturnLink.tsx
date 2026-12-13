"use client";

import type { ComponentProps } from "react";
import InternalLink from "./InternalLink";

// Only go back to a known same-site page. Direct visits use the supplied link.
export default function WebReturnLink(
  props: ComponentProps<typeof InternalLink>,
) {
  return (
    <InternalLink
      {...props}
      onClick={(event) => {
        if (
          event.button ||
          event.metaKey ||
          event.altKey ||
          event.ctrlKey ||
          event.shiftKey
        )
          return;
        const nav = (
          window as Window & {
            navigation?: {
              currentEntry?: { index: number };
              entries(): { url?: string | null }[];
            };
          }
        ).navigation;
        const index = nav?.currentEntry?.index ?? -1;
        const previous = nav?.entries()[index - 1]?.url;
        if (!previous) return;
        const url = new URL(previous);
        if (
          url.origin !== location.origin ||
          url.pathname === location.pathname ||
          /^\/(login|register|auth|reset-password)(\/|$)/.test(url.pathname)
        )
          return;
        event.preventDefault();
        window.history.back();
      }}
    />
  );
}
