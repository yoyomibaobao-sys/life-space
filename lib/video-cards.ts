import { supabase } from "@/lib/supabase";
import { normalizeSupportedVideoUrl } from "@/lib/video-card-validation";
export { getVideoPlatformLabel, normalizeSupportedVideoUrl } from "@/lib/video-card-validation";

export type VideoCardVisibility = "private" | "public";
export type VideoCardSourceType = "original" | "quoted";

export type VideoCardCategory = {
  id: string;
  user_id: string;
  name: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type VideoCardCategorySummary = Pick<VideoCardCategory, "id" | "name">;

export type VideoCardRow = {
  id: string;
  user_id: string;
  title: string;
  video_url: string;
  description: string | null;
  source_type: VideoCardSourceType;
  source_credit: string | null;
  visibility: VideoCardVisibility;
  category_id: string | null;
  created_at: string;
  updated_at: string;
  category?: VideoCardCategorySummary | null;
};

export type VideoCardListItem = VideoCardRow & {
  authorName: string;
  authorAvatarUrl: string | null;
};

const VIDEO_CARD_SELECT =
  "id,user_id,title,video_url,description,source_type,source_credit,visibility,category_id,created_at,updated_at,category:video_card_categories(id,name)";

const VIDEO_CARD_PUBLIC_SELECT =
  "id,user_id,title,video_url,description,source_type,source_credit,visibility,created_at,updated_at";

export async function loadMyVideoCards(userId: string, from?: number, to = 999): Promise<VideoCardRow[]> {
  const query = supabase
    .from("video_cards")
    .select(VIDEO_CARD_SELECT)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  const { data, error } = await (from === undefined ? query : query.range(from, to));
  if (error) throw error;
  return (data || []) as unknown as VideoCardRow[];
}

export async function loadVideoCardCategories(userId: string): Promise<VideoCardCategory[]> {
  const { data, error } = await supabase
    .from("video_card_categories")
    .select("id,user_id,name,sort_order,created_at,updated_at")
    .eq("user_id", userId)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data || []) as VideoCardCategory[];
}

export async function loadPublicVideoCards(authorId: string): Promise<VideoCardListItem[]> {
  const { data, error } = await supabase
    .from("video_cards")
    .select(VIDEO_CARD_PUBLIC_SELECT)
    .eq("user_id", authorId)
    .eq("visibility", "public")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(60);
  if (error) throw error;

  return hydratePublicVideoCards(data || []);
}

export async function loadFollowedVideoCards(userId: string, from?: number, to = 999) {
  const query = supabase.from("video_card_follows")
    .select("created_at,card:video_cards!inner(" + VIDEO_CARD_PUBLIC_SELECT + ")")
    .eq("user_id", userId).eq("card.visibility", "public").order("created_at", { ascending: false });
  const { data, error } = await (from === undefined ? query : query.range(from, to));
  if (error) throw error;
  return hydratePublicVideoCards(((data || []) as unknown as { card: VideoCardRow }[]).map(row => row.card));
}

async function hydratePublicVideoCards(rows: unknown[]) {
  const cards = rows as Array<Omit<VideoCardRow, "category_id" | "category">>;
  if (cards.length === 0) return [];
  const authorIds = Array.from(new Set(cards.map((card) => card.user_id)));
  const { data: profileData, error: profileError } = await supabase
    .from("public_profiles")
    .select("id,username,avatar_url")
    .in("id", authorIds);
  if (profileError) throw profileError;

  const profiles = new Map(
    ((profileData || []) as Array<{ id: string; username: string | null; avatar_url: string | null }>)
      .map((profile) => [profile.id, profile]),
  );
  return cards.map((card) => ({
    ...card,
    category_id: null,
    authorName: profiles.get(card.user_id)?.username || (card.user_id.slice(0, 8)),
    authorAvatarUrl: profiles.get(card.user_id)?.avatar_url || null,
  }));
}

export async function createVideoCard(input: {
  title: string;
  videoUrl: string;
  description?: string | null;
  sourceType: VideoCardSourceType;
  sourceCredit?: string | null;
  visibility: VideoCardVisibility;
}) {
  const videoUrl = normalizeSupportedVideoUrl(input.videoUrl);
  if (!videoUrl) throw new Error("video_card_url_unsupported");
  const { data, error } = await supabase.rpc("create_video_card", {
    p_title: input.title.trim(),
    p_video_url: videoUrl,
    p_description: input.description?.trim() || null,
    p_source_type: input.sourceType,
    p_source_credit: input.sourceType === "quoted" ? input.sourceCredit?.trim() || null : null,
    p_visibility: input.visibility,
    p_category_id: null,
  });
  if (error) throw error;
  const id = typeof data === "string" ? data : Array.isArray(data) ? String(data[0] || "") : "";
  if (!id) throw new Error("video_card_create_failed");
  return id;
}

export async function updateVideoCard(input: {
  id: string;
  userId: string;
  title: string;
  videoUrl: string;
  description?: string | null;
  sourceType: VideoCardSourceType;
  sourceCredit?: string | null;
  visibility: VideoCardVisibility;
}) {
  const videoUrl = normalizeSupportedVideoUrl(input.videoUrl);
  if (!videoUrl) throw new Error("video_card_url_unsupported");
  const { data, error } = await supabase
    .from("video_cards")
    .update({
      title: input.title.trim(),
      video_url: videoUrl,
      description: input.description?.trim() || null,
      source_type: input.sourceType,
      source_credit: input.sourceType === "quoted" ? input.sourceCredit?.trim() || null : null,
      visibility: input.visibility,
    })
    .eq("id", input.id)
    .eq("user_id", input.userId)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!data?.id) throw new Error("video_card_not_found_or_forbidden");
}

// Owner visibility is independent of content editing and survives downgrade.
export async function setVideoCardVisibility(cardId: string, userId: string, visibility: VideoCardVisibility) {
  const { data, error } = await supabase.from("video_cards").update({ visibility })
    .eq("id", cardId).eq("user_id", userId).select("id").maybeSingle();
  if (error) throw error;
  if (!data?.id) throw new Error("video_card_not_found_or_forbidden");
}

export async function assignVideoCardCategory(
  cardId: string,
  userId: string,
  categoryId: string | null,
) {
  const { data, error } = await supabase
    .from("video_cards")
    .update({ category_id: categoryId })
    .eq("id", cardId)
    .eq("user_id", userId)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!data?.id) throw new Error("video_card_not_found_or_forbidden");
}

export function getVideoCardErrorText(error: unknown, language: "zh" | "en" = "zh") {
  const message = error && typeof error === "object" && "message" in error ? String(error.message) : String(error || "");
  if (message.includes("video_card_plus_required")) {
    return language === "en" ? "Only Plus members can create or edit media items." : "仅 Plus 会员可以创建或编辑媒体。";
  }
  if (message.includes("video_card_url_unsupported")) {
    return language === "en" ? "Use a YouTube or Bilibili link." : "请填写 YouTube 或哔哩哔哩视频链接。";
  }
  if (message.includes("video_card_source_invalid")) {
    return language === "en" ? "Add the source for a quoted video." : "引用视频请填写引用来源。";
  }
  if (message.includes("video_card_category_forbidden")) {
    return language === "en" ? "That category is unavailable." : "所选分类不可用。";
  }
  return language === "en" ? "The media item could not be saved. Try again." : "媒体条目保存失败，请重试。";
}
