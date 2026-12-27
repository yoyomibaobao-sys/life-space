import { PUBLIC_PROFILE_SELECT } from "@/lib/domain-types";
import { getMediaStoragePathFromUrl, resolveMediaDisplayPairs } from "@/lib/media-urls";
import {
  type MarketItemCategory,
  type MarketPostRow,
  type MarketPostType,
} from "@/lib/market-types";
import { supabase } from "@/lib/supabase";

export type MarketProfileBrief = {
  id: string;
  username: string | null;
  avatar_url: string | null;
  country_name: string | null;
  region_name: string | null;
  city_name: string | null;
};

export type MarketArchiveBrief = {
  id: string;
  title: string | null;
  system_name: string | null;
  species_name_snapshot: string | null;
};

export type MarketPostDisplayRow = MarketPostRow & {
  coverPending?: boolean;
  display_cover_image_url?: string | null;
  display_cover_thumb_url?: string | null;
};

export type MarketFeedParams = {
  userId?: string;
  typeFilter?: "all" | MarketPostType;
  categoryFilter?: "all" | MarketItemCategory;
  limit?: number;
  offset?: number;
  favoriteIds?: string[];
  sessionManagedByPage?: boolean;
};

export type MarketFeedResult = {
  items: MarketPostDisplayRow[];
  profiles: Map<string, MarketProfileBrief>;
  archives: Map<string, MarketArchiveBrief>;
  currentUserId: string | null;
  error: unknown | null;
};

async function attachMarketPostDisplayUrls<T extends MarketPostRow>(rows: T[]) {
  const pairs = await resolveMediaDisplayPairs(
    supabase,
    rows.map((row) => ({
      url: row.cover_image_url,
      path: row.cover_image_path,
      thumb_url: row.cover_thumb_url,
      thumb_path: row.cover_thumb_path,
    })),
    { failOnError: true },
  );

  if (rows.some((row, index) =>
    (row.cover_image_path || getMediaStoragePathFromUrl(row.cover_image_url)) && !pairs[index]?.display_url
  )) throw new Error("market_media_display_url_failed");

  return rows.map((row, index) => ({
    ...row,
    display_cover_image_url: pairs[index]?.display_url || null,
    display_cover_thumb_url: pairs[index]?.display_thumb_url || null,
  }));
}

export async function fetchMarketFeed({
  userId,
  typeFilter = "all",
  categoryFilter = "all",
  limit = 80,
  offset,
  favoriteIds,
  sessionManagedByPage = false,
}: MarketFeedParams = {}): Promise<MarketFeedResult> {
  try {
    // Public browsing must not wait for the optional account lookup.
    const userLookup = sessionManagedByPage ? Promise.resolve(null) : supabase.auth.getUser().then(({ data }) => data.user).catch(() => null);

    let query = supabase
      .from("market_posts")
      .select("*")
      .order("created_at", { ascending: false });
    // Saved listings may have ended. The existing post policy still gates visibility.
    query = favoriteIds ? query.in("id", favoriteIds) : query.eq("status", "active");
    if (userId) query = query.eq("user_id", userId);
    query = offset === undefined ? query.limit(limit) : query.order("id",{ascending:false}).range(offset,offset+limit-1);

    if (typeFilter !== "all") {
      query = query.eq("post_type", typeFilter);
    }
    if (categoryFilter !== "all") {
      query = query.eq("item_category", categoryFilter);
    }

    const { data, error } = await query;
    if (error) {
      return {
        items: [],
        profiles: new Map(),
        archives: new Map(),
        currentUserId: null,
        error,
      };
    }

    const source = (data || []) as MarketPostRow[];
    const displayRows = attachMarketPostDisplayUrls(source).catch(error => {
      if (!favoriteIds) throw error;
      return source;
    });
    const userIds = Array.from(new Set(source.map((item) => item.user_id)));
    const archiveIds = Array.from(
      new Set(source.map((item) => item.archive_id).filter(Boolean)),
    ) as string[];

    const [rows, profilesResult, archivesResult] = await Promise.all([
      displayRows,
      userIds.length
        ? supabase
            .from("public_profiles")
            .select(PUBLIC_PROFILE_SELECT)
            .in("id", userIds)
        : Promise.resolve({ data: [], error: null }),
      archiveIds.length
        ? supabase
            .from("archives")
            .select("id, title, system_name, species_name_snapshot")
            .in("id", archiveIds)
        : Promise.resolve({ data: [], error: null }),
    ]);

    const profiles = new Map(
      ((profilesResult.data || []) as MarketProfileBrief[]).map((profile) => [
        profile.id,
        profile,
      ]),
    );
    const archives = new Map(
      ((archivesResult.data || []) as MarketArchiveBrief[]).map((archive) => [
        archive.id,
        archive,
      ]),
    );

    const user = await Promise.race([
      userLookup,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
    ]);
    return {
      items: rows,
      profiles,
      archives,
      currentUserId: user?.id || null,
      error: profilesResult.error || archivesResult.error || null,
    };
  } catch (error) {
    return {
      items: [],
      profiles: new Map(),
      archives: new Map(),
      currentUserId: null,
      error,
    };
  }
}
