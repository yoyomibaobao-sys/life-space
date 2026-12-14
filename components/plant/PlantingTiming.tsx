"use client";

import { useEffect, useRef } from "react";
import { requestAndroidRemoteApi } from "@/lib/android-remote-api";
import { useInternalNavigate } from "@/components/navigation/InternalLink";
import { supabase } from "@/lib/supabase";
import { mountTiming } from "./planting-timing.mjs";

const path = "/api/planting-timing";

async function evaluate(input: unknown, native: boolean) {
  if (native) {
    const response = await requestAndroidRemoteApi<{ error?: string }>(path, {
      method: "POST",
      json: input,
    });
    if (!response.ok)
      throw new Error(
        response.data?.error ||
          (response.status === 401
            ? "请先登录后使用今日适种。"
            : "无法连接种植指引，请检查网络。"),
      );
    return response.data;
  }
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const response = await fetch(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(session ? { Authorization: "Bearer " + session.access_token } : {}),
    },
    body: JSON.stringify(input),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "筛选失败，请重试。");
  return data;
}

export default function PlantingTiming({
  onBack,
  onOpen,
}: {
  onBack: () => void;
  onOpen: (href: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const navigate = useInternalNavigate();
  const actions = useRef({ onBack, onOpen });
  actions.current = { onBack, onOpen };
  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const root = node.shadowRoot ?? node.attachShadow({ mode: "open" });
    let dispose: (() => void) | undefined;
    let active: string | undefined;
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      const account = session?.user.id ?? "guest";
      if (active === account) return;
      dispose?.();
      active = account;
      dispose = mountTiming(
        root,
        (input: unknown) => evaluate(input, Boolean(navigate)),
        (id: string) =>
          actions.current.onOpen(
            "/plant/" + encodeURIComponent(id) + "?from=planting-timing",
          ),
        () => actions.current.onBack(),
        account,
      );
    });
    return () => {
      data.subscription.unsubscribe();
      dispose?.();
    };
  }, [navigate]);
  return <div ref={host} data-planting-timing="" data-native={navigate ? "true" : undefined} />;
}
