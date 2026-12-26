"use client";

import { useEffect, useRef, useState, type ComponentPropsWithoutRef } from "react";
import { useGuardedRecordImage } from "@/lib/use-guarded-record-image";

export default function GuardedRecordImage({ src, fallbackSrc, ...props }: ComponentPropsWithoutRef<"img"> & { fallbackSrc?: string }) {
  // Protected images use fetch, so native lazy loading alone cannot defer them.
  const element = useRef<HTMLImageElement>(null);
  const [nearby, setNearby] = useState(false);
  useEffect(() => {
    if (props.loading !== "lazy" || nearby || !element.current) return;
    if (typeof IntersectionObserver === "undefined") { setNearby(true); return; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setNearby(true);
        observer.disconnect();
      }
    }, {rootMargin: "360px 0px"});
    observer.observe(element.current);
    return () => observer.disconnect();
  }, [props.loading, nearby]);
  const [failed, setFailed] = useState<string>();
  const source = typeof src === "string" && src === failed ? fallbackSrc : src;
  const imageUrl = useGuardedRecordImage((props.loading !== "lazy" || nearby) && typeof source === "string" ? source : undefined, fallbackSrc);
  return <img ref={element} {...props} src={typeof source === "string" ? imageUrl : source} onError={(event) => {
    if (typeof src === "string" && fallbackSrc && fallbackSrc !== src) setFailed(src);
    props.onError?.(event);
  }} />;
}
