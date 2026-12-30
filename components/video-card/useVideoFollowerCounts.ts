"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

export function useVideoFollowerCounts(cards: readonly {id:string}[], viewer?: string | null) {
  const key = cards.map(card => card.id).join(",");
  const [revision, refresh] = useState(0);
  const [result, setResult] = useState<{viewer?:string|null; counts:Map<string,number>}>();
  useEffect(() => {
    if (!key) return;
    let active = true;
    const ids = key.split(",");
    const requests = [];
    for (let start = 0; start < ids.length; start += 100) {
      requests.push(supabase.from("video_card_follower_counts").select("card_id,follower_count").in("card_id",ids.slice(start,start+100)));
    }
    void Promise.all(requests).then(results => {
      if (!active) return;
      const counts = new Map<string,number>();
      for (const {data} of results) for (const row of data || []) counts.set(row.card_id, Number(row.follower_count));
      setResult({ viewer, counts });
    }).catch(() => { /* Keep the media list usable when totals are unavailable. */ });
    return () => { active = false; };
  }, [key, viewer, revision]);
  return {counts: result && viewer === result.viewer ? result.counts : undefined, reloadCounts: () => refresh(n=>n+1)};
}
