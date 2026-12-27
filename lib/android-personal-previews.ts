import { getAndroidAuthSnapshot } from "./android-auth-state";
import { fetchMarketFeed } from "./market-feed";
import { supabase } from "./supabase";
import { hydrateExperienceCardListItems } from "./experience-cards";
import type { ExperienceCardRow } from "./experience-card-types";
import { loadMyVideoCards, loadVideoCardCategories, loadFollowedVideoCards } from "./video-cards";
import { firstScreen, previewExperienceCards, requestList, warmThumbnails } from "./android-first-screen";

const size = 8;

export function marketHead(owner: string, language: string, background = false) {
  return requestList(JSON.stringify([owner, language, "market"]), async () => {
    const result = await fetchMarketFeed({ limit: size, offset: 0, sessionManagedByPage: true });
    if (result.error) throw result.error;
    const items = result.items.map(item => ({
      ...item, cover_image_url: null, display_cover_image_url: null,
      display_cover_thumb_url: item.display_cover_thumb_url !== item.display_cover_image_url ? item.display_cover_thumb_url : null,
    }));
    const cache = firstScreen(owner, language, "market");
    cache.save({ items, profiles: [...result.profiles].filter(([id]) => items.some(row => row.user_id === id)) });
    if (getAndroidAuthSnapshot().sessionUserId === owner) warmThumbnails(items.map(row => row.display_cover_thumb_url));
    return result;
  }, background);
}
export async function readPersonalExperience(owner: string, language: "zh" | "en", offset = 0) {
  const {data, error} = await supabase.from("experience_cards").select("*").eq("user_id",owner)
    .order("updated_at",{ascending:false}).order("id",{ascending:false}).range(offset,offset ? 999 : size-1);
  if (error) throw error;
  const rows = (data ?? []) as ExperienceCardRow[];
  const [cards, states] = await Promise.all([
    hydrateExperienceCardListItems(rows, language),
    Promise.all(rows.map(async row => {
      const result = await supabase.rpc("is_experience_card_public",{p_card_id:row.id});
      if (result.error) throw result.error;
      return (Array.isArray(result.data) ? result.data[0] : result.data) === true;
    }))
  ]);
  return cards.map((card,index) => ({...card,isPubliclyAvailable:states[index]}));
}

export function personalExperienceHead(owner: string, language: "en"|"zh", background=false) {
  return requestList(JSON.stringify([owner,language,"personal-exp"]),async () => {
    const cards = await readPersonalExperience(owner,language);
    firstScreen(owner,language,"my-experience").save<typeof cards>(previewExperienceCards(cards), cards);
    if (getAndroidAuthSnapshot().sessionUserId === owner) warmThumbnails(cards.map(card=>card.thumbnailUrl));
    return cards;
  },background);
}
export function personalVideoHead(owner: string, language: string, background=false) {
  return requestList(JSON.stringify([owner,language,"personal-video"]),async () => {
    const [cards,categories] = await Promise.all([loadMyVideoCards(owner,0,size-1),loadVideoCardCategories(owner)]);
    firstScreen(owner,language,"my-videos").save({cards,categories});
    return {cards,categories};
  },background);
}
export function followedVideoHead(owner: string, language: string, background=false) {
  return requestList(JSON.stringify([owner,language,"followed-video"]),async () => {
    const items = await loadFollowedVideoCards(owner,0,size-1);
    firstScreen(owner,language,"following-videos").save({user:owner,items});
    return items;
  },background);
}
