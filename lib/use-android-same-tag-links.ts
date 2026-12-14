"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { ArchiveDetailArchive, RecordItem } from "@/lib/archive-detail-types";

type Link = { tag: string; count: number; href: string };
type Related = { id: string; record_tags?: { tag?: string; tag_type?: string; is_active?: boolean }[] };
export function useAndroidSameTagLinks(archive: ArchiveDetailArchive | null | undefined, records: RecordItem[], enabled = true) {
  const scope = archive ? JSON.stringify([archive.id, archive.category, archive.species_id, archive.species_name_snapshot, archive.system_name]) : "";
  const tags = JSON.stringify([...new Set(records.flatMap(record => record.display_tags || []))].sort());
  const [loaded, setLoaded] = useState<{ scope: string; tags: string; rows: Related[] } | null>(null);
  useEffect(() => {
    if (!enabled || !archive || tags === "[]") return;
    let active = true;
    async function read() {
      if (!archive) return;
      let query = supabase.from("records").select("id,record_tags(tag,tag_type,is_active),archives!inner(id,category,species_id,species_name_snapshot,system_name,is_public)")
        .eq("visibility", "public").eq("archives.is_public", true).is("trashed_at", null).is("archives.trashed_at", null);
      if (archive.category === "plant") {
        if (archive.species_id) query = query.eq("archives.species_id", archive.species_id);
        else if (archive.species_name_snapshot) query = query.eq("archives.species_name_snapshot", archive.species_name_snapshot);
        else return;
      } else if (archive.system_name) query = query.eq("archives.category", archive.category).eq("archives.system_name", archive.system_name);
      else return;
      const { data, error } = await query;
      if (active && !error) setLoaded({ scope, tags, rows: (data || []) as Related[] });
    }
    void read().catch(() => undefined);
    return () => { active = false; };
  }, [scope, tags, enabled]);
  return (record: RecordItem): Link[] => {
    if (!enabled || !archive || loaded?.scope !== scope || loaded.tags !== tags) return [];
    return (record.display_tags || []).flatMap(tag => {
      const count = loaded.rows.filter(row => row.id !== record.id && row.record_tags?.some(value => value.tag === tag && value.tag_type === "behavior" && value.is_active !== false)).length;
      if (!count) return [];
      const params = new URLSearchParams({ type: "records", tag, fromRecord: record.id, fromArchive: archive.id, fromTitle: archive.title || archive.system_name || archive.species_name_snapshot || "" });
      const guide = archive.category === "plant" ? archive.species_name_snapshot || archive.system_name : archive.system_name;
      if (guide) params.set("guide", guide);
      if (archive.category === "plant" && archive.species_id) params.set("species", archive.species_id);
      else {
        const name = archive.category === "plant" ? archive.species_name_snapshot : archive.system_name;
        if (!name) return [];
        params.set("name", name);
        if (archive.category !== "plant" && archive.category) params.set("category", archive.category);
      }
      return [{tag,count,href:`/discover/search?${params.toString()}`}];
    });
  };
}
