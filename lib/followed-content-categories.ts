import { supabase } from "@/lib/supabase";

export type FollowedContentCategoryScope = "records" | "experience_cards" | "video_cards";

export type FollowedContentCategory = {
  id: string;
  scope: FollowedContentCategoryScope;
  name: string;
  sort_order: number;
};

export type FollowedContentCategoryAssignment = {
  scope: FollowedContentCategoryScope;
  item_id: string;
  category_id: string;
};

export function followedContentCategoryKey(scope: FollowedContentCategoryScope, itemId: string) {
  return `${scope}:${itemId}`;
}

export function normalizeFollowedCategoryName(value: string) {
  const name = value.trim();
  if (!name || name.length > 30 || name === "全部" || name.toLocaleLowerCase() === "all") {
    throw new Error("invalid_category_name");
  }
  return name;
}

export async function loadFollowedContentCategories(userId: string) {
  const [categoriesResult, assignmentsResult] = await Promise.all([
    supabase
      .from("followed_content_categories")
      .select("id, scope, name, sort_order")
      .eq("user_id", userId)
      .order("scope", { ascending: true })
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true }),
    supabase
      .from("followed_content_category_assignments")
      .select("scope, item_id, category_id")
      .eq("user_id", userId)
      .in("scope", ["records", "experience_cards", "video_cards"]),
  ]);

  if (categoriesResult.error) throw categoriesResult.error;
  if (assignmentsResult.error) throw assignmentsResult.error;

  const categories = (categoriesResult.data || []) as FollowedContentCategory[];
  const assignments = Object.fromEntries(
    ((assignmentsResult.data || []) as FollowedContentCategoryAssignment[]).map((item) => [
      followedContentCategoryKey(item.scope, item.item_id),
      item.category_id,
    ]),
  );

  return { categories, assignments };
}

export async function createFollowedContentCategory(
  userId: string,
  scope: FollowedContentCategoryScope,
  rawName: string,
  sortOrder: number,
) {
  const name = normalizeFollowedCategoryName(rawName);
  const { data, error } = await supabase
    .from("followed_content_categories")
    .insert({ user_id: userId, scope, name, sort_order: sortOrder })
    .select("id, scope, name, sort_order")
    .single();
  if (error) throw error;
  return data as FollowedContentCategory;
}

export async function renameFollowedContentCategory(
  userId: string,
  scope: FollowedContentCategoryScope,
  categoryId: string,
  rawName: string,
) {
  const name = normalizeFollowedCategoryName(rawName);
  const { error } = await supabase
    .from("followed_content_categories")
    .update({ name })
    .eq("id", categoryId)
    .eq("user_id", userId)
    .eq("scope", scope);
  if (error) throw error;
  return name;
}

export async function deleteFollowedContentCategory(
  userId: string,
  scope: FollowedContentCategoryScope,
  categoryId: string,
) {
  const { error } = await supabase
    .from("followed_content_categories")
    .delete()
    .eq("id", categoryId)
    .eq("user_id", userId)
    .eq("scope", scope);
  if (error) throw error;
}

export async function assignFollowedContentCategory(
  userId: string,
  scope: FollowedContentCategoryScope,
  itemId: string,
  categoryId: string | null,
) {
  const query = supabase.from("followed_content_category_assignments");
  const result = categoryId
    ? await query.upsert(
        { user_id: userId, scope, item_id: itemId, category_id: categoryId },
        { onConflict: "user_id,scope,item_id" },
      )
    : await query
        .delete()
        .eq("user_id", userId)
        .eq("scope", scope)
        .eq("item_id", itemId);
  if (result.error) throw result.error;
}
