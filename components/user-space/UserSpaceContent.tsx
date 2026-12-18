"use client";

import { supabase } from "@/lib/supabase";
import { useEffect, useMemo, useRef, useState } from "react";

import { loadPublicVideoCards, type VideoCardListItem } from "@/lib/video-cards";
import PublicVideoCardGallery from "@/components/video-card/PublicVideoCardGallery";
import PublicExperienceGallery from "@/components/experience-card/PublicExperienceGallery";
import { hydrateExperienceCardListItems } from "@/lib/experience-cards";
import type { ExperienceCardListItem, ExperienceCardRow } from "@/lib/experience-card-types";
import UiIcon from "@/components/ui/UiIcon";
import info from "./UserInfo.module.css";
import InternalLink from "@/components/navigation/InternalLink";
import UserSpaceHeader from "@/components/user-space/UserSpaceHeader";
import UserSpaceFilters from "@/components/user-space/UserSpaceFilters";
import UserSpaceArchiveList from "@/components/user-space/UserSpaceArchiveList";
import { type MediaItem } from "@/lib/domain-types";
import MobileMarketFeedCard, { mobileMarketListStyle } from "@/components/market/MobileMarketFeedCard";
import { fetchMarketFeed, type MarketPostDisplayRow, type MarketProfileBrief } from "@/lib/market-feed";
import { resolveMediaDisplayPairs } from "@/lib/media-urls";
import { type ArchiveCategory } from "@/lib/archive-categories";
import { buildLoginHref, getCurrentInternalPath } from "@/lib/auth-return";
import {
  canCreateMembershipContent,
  getCreateContentBlockedText,
  normalizeMembershipRpcResult,
} from "@/lib/membership";
import { showToast } from "@/components/Toast";
import { useLanguage } from "@/lib/i18n/useLanguage";
import type { UserSpaceTag } from "@/lib/user-space-types";
import {
  DEFAULT_ARCHIVE_CATEGORY_DEPTHS,
  getArchiveCategoryDepth,
  getCloudArchiveCategoryDepths,
  type ArchiveCategoryDepths,
} from "@/lib/archive-category-settings";

type Category = "all" | ArchiveCategory;

type UserSpaceArchive = {
  id: string;
  title: string | null;
  category: string | null;
  system_name: string | null;
  species_name_snapshot: string | null;
  sub_tag_id: string | null;
  group_tag_id: string | null;
  status: string | null;
  record_count: number | null;
  view_count: number | null;
  created_at?: string | null;
  ended_at?: string | null;
};

type UserSpaceRecord = {
  id: string;
  archive_id: string;
  note: string | null;
  record_time: string;
  primary_image_url: string | null;
  display_primary_image_url?: string | null;
  status?: string | null;
  status_tag?: string | null;
  media?: MediaItem[];
};

type UserSpaceSubTag = {
  id: string;
  name: string | null;
  category: string | null;
};

type UserSpaceGroupTag = {
  id: string;
  name: string | null;
  sub_tag_id: string | null;
};

type ArchiveFollowIdRow = {
  archive_id: string;
};

type UserSpaceArchiveStats = {
  count: number;
  latest: UserSpaceRecord;
  hasHelp: boolean;
  hasResolved?: boolean;
};

function getMediaUrl(media?: MediaItem | null) {
  return media?.display_url || "";
}

function getMediaPreviewUrl(media?: MediaItem | null) {
  return media?.display_thumb_url || getMediaUrl(media);
}

export default function UserSpaceContent({ userId, onLogin, onBack, mobileMode = false }: { onBack?: () => void; userId: string; onLogin: (href: string) => void; mobileMode?: boolean }) {
  const { language, t } = useLanguage();
  const [section, setSection] = useState<"info" | "projects" | "experience" | "videos">("info");
  const [authorCards, setAuthorCards] = useState<{owner:string; viewer:string | null; cards:ExperienceCardListItem[]} | null>(null);
  const [publicVideos, setPublicVideos] = useState<{ owner: string; cards: VideoCardListItem[] } | null>(null);
  const [publicMarket, setPublicMarket] = useState<{ owner: string; items: MarketPostDisplayRow[]; profiles: Map<string, MarketProfileBrief> } | null>(null);
  useEffect(() => {
    let active = true;
    void loadPublicVideoCards(userId).then(cards => {
      if (active) setPublicVideos({ owner: userId, cards });
    }).catch(error => { console.error("Unable to load author media items", error); });
    return () => { active = false; };
  }, [userId]);

  useEffect(() => {
    let active = true;
    void fetchMarketFeed({ userId, limit: 40 }).then(result => {
      if (active) setPublicMarket({ owner: userId, items: result.items, profiles: result.profiles });
    }).catch(error => { console.error("Unable to load author market listings", error); });
    return () => { active = false; };
  }, [userId]);

  async function refreshPublicMarket() {
    const result = await fetchMarketFeed({ userId, limit: 40 });
    setPublicMarket({ owner: userId, items: result.items, profiles: result.profiles });
  }

  const [viewerId, setViewerId] = useState<string | null>(null);
  const [region, setRegion] = useState("");
  const [marketCount, setMarketCount] = useState<number | null>(null);
  const [videoCount, setVideoCount] = useState<number | null>(null);
  const [following, setFollowing] = useState<number | null>(null);
  const [followers, setFollowers] = useState<number | null>(null);
  const [sources, setSources] = useState<Array<{id:string; title:string; href:string}> | null>(null);
  useEffect(() => {
    let active = true;
    void Promise.all([
      supabase.from("market_posts").select("id", { count:"exact", head:true }).eq("user_id", userId).eq("status","active"),
      supabase.from("video_cards").select("id", { count:"exact", head:true }).eq("user_id",userId).eq("visibility","public"),
      supabase.from("follows").select("id", { count:"exact", head:true }).eq("following_id",userId),
      supabase.from("follows").select("id", { count:"exact", head:true }).eq("follower_id",userId),
      supabase.from("comment_flowers")
        .select("id,record:records!inner(id,note,visibility,archive:archives!inner(id,title,is_public))")
        .eq("receiver_user_id",userId).is("revoked_at",null).eq("record.visibility","public").eq("record.archive.is_public",true),
    ]).then(([market, videos, follows, outgoing, marks]) => {
      if (!active) return;
      setMarketCount(market.count);
      setVideoCount(videos.count);
      setFollowers(follows.count);
      setFollowing(outgoing.count);
      if (!marks.error) {
        const rows = marks.data as unknown as Array<{id:string; record:{id:string; note:string | null; archive:{id:string;title:string}}}>;
        setSources(rows.map(({id,record}) => ({id, title:record.note || record.archive.title,
          href:`/archive/${record.archive.id}?record=${record.id}`})));
      }
    });
    return () => { active = false; };
  }, [userId, viewerId]);
  const [username, setUsername] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  useEffect(() => {

    let active = true;
    void (async () => {
      const {data, error} = await supabase.from("experience_cards").select("*").eq("user_id",userId).eq("status","published").order("updated_at",{ascending:false});
      if (error) throw error;
      const rows = (data || []) as ExperienceCardRow[];
      const checks = await Promise.all(rows.map(row => supabase.rpc("is_experience_card_public",{p_card_id:row.id})));
      const cards = await hydrateExperienceCardListItems(rows.filter((_,i) => !checks[i].error && Boolean(Array.isArray(checks[i].data) ? checks[i].data[0] : checks[i].data)),language);
      if (active) setAuthorCards({owner:userId,viewer:viewerId,cards});
    })().catch(error => { console.error("Unable to load author experience cards",error); });
    return () => {active = false;};
  },[userId,viewerId,language]);

  const [isFollowingUser, setIsFollowingUser] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [archives, setArchives] = useState<UserSpaceArchive[]>([]);
  const [records, setRecords] = useState<UserSpaceRecord[]>([]);
  const [subTags, setSubTags] = useState<UserSpaceSubTag[]>([]);
  const [groupTags, setGroupTags] = useState<UserSpaceGroupTag[]>([]);

  const [activeCategory, setActiveCategory] = useState<Category>("all");
  const [activeSubTag, setActiveSubTag] = useState<string | null>(null);
  const [activeGroupTag, setActiveGroupTag] = useState<string | null>(null);

  const [archiveFollowerCounts, setArchiveFollowerCounts] = useState<Record<string, number>>({});
  const [categoryDepths, setCategoryDepths] = useState<ArchiveCategoryDepths>({
    ...DEFAULT_ARCHIVE_CATEGORY_DEPTHS,
  });

  const loadingRef = useRef(false);

  async function loadData() {
    if (loadingRef.current) return;
    loadingRef.current = true;

    try {
      setCategoryDepths(
        await getCloudArchiveCategoryDepths(userId).catch(() => ({
          ...DEFAULT_ARCHIVE_CATEGORY_DEPTHS,
        })),
      );
      const { data: profile } = await supabase
        .from("public_profiles")
        .select("username, avatar_url, country_name, region_name, city_name")
        .eq("id", userId)
        .maybeSingle();

      setRegion([...new Set([profile?.country_name, profile?.region_name, profile?.city_name].filter(Boolean))].join(" · "));
      setUsername(profile?.username || "");
      setAvatarUrl(profile?.avatar_url || null);

      const { data: archivesData } = await supabase
        .from("archives")
        .select("*")
        .eq("user_id", userId)
        .eq("is_public", true)
        .order("created_at", { ascending: false });

      const safeArchives = (archivesData || []) as UserSpaceArchive[];
      setArchives(safeArchives);

      const archiveIds = safeArchives.map((a) => a.id);

      const {
        data: { user },
      } = await supabase.auth.getUser();
      setViewerId(user?.id || null);

      const [subTagResult, groupTagResult, recordsResult, followerCountsResult] =
        await Promise.all([
          supabase
            .from("sub_tags")
            .select("*")
            .eq("user_id", userId)
            .order("created_at", { ascending: true }),
          supabase.rpc("get_public_user_space_group_tags", {
            p_user_id: userId,
          }),
          archiveIds.length === 0
            ? Promise.resolve({ data: [] as UserSpaceRecord[] })
            : supabase
                .from("records")
                .select("*, media(*)")
                .in("archive_id", archiveIds)
                .eq("visibility", "public")
                .order("record_time", { ascending: false }),
          archiveIds.length > 0
            ? supabase
                .from("archive_follows")
                .select("archive_id")
                .in("archive_id", archiveIds)
            : Promise.resolve({ data: [] as ArchiveFollowIdRow[] }),
        ]);

      setSubTags((subTagResult.data || []) as UserSpaceSubTag[]);
      setGroupTags((groupTagResult.data || []) as UserSpaceGroupTag[]);
      setRecords(
        await attachRecordMediaDisplayUrls(
          (recordsResult.data || []) as UserSpaceRecord[]
        )
      );
      setArchiveFollowerCounts(
        ((followerCountsResult.data || []) as ArchiveFollowIdRow[]).reduce<Record<string, number>>(
          (counts, row) => {
            counts[row.archive_id] = (counts[row.archive_id] || 0) + 1;
            return counts;
          },
          {},
        ),
      );
      if (user?.id && user.id !== userId) {
        const { data: userFollow } = await supabase
          .from("follows")
          .select("following_id")
          .eq("follower_id", user.id)
          .eq("following_id", userId)
          .maybeSingle();
        setIsFollowingUser(Boolean(userFollow));
      } else {
        setIsFollowingUser(false);
      }
    } finally {
      loadingRef.current = false;
    }
  }

  async function attachRecordMediaDisplayUrls(
    nextRecords: UserSpaceRecord[]
  ): Promise<UserSpaceRecord[]> {
    const allMedia = nextRecords.flatMap((record) => record.media || []);
    const primarySourceCount = nextRecords.length;
    const displayPairs = await resolveMediaDisplayPairs(supabase, [
      ...nextRecords.map((record) => ({ url: record.primary_image_url })),
      ...allMedia,
    ]);
    const primaryPairs = displayPairs.slice(0, primarySourceCount);
    const displayMedia = allMedia.map((media, index) => ({
      ...media,
      ...displayPairs[primarySourceCount + index],
    }));
    const recordsWithDisplayPrimary = nextRecords.map((record, index) => ({
      ...record,
      display_primary_image_url:
        primaryPairs[index]?.display_url || null,
    }));

    let mediaIndex = 0;

    return recordsWithDisplayPrimary.map((record) => {
      const mediaCount = record.media?.length || 0;
      const media = displayMedia.slice(mediaIndex, mediaIndex + mediaCount);
      mediaIndex += mediaCount;
      return { ...record, media };
    });
  }

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const publicArchiveIds = useMemo(
    () => new Set(archives.map((a) => a.id)),
    [archives]
  );

  const visibleSubTags = useMemo(() => {
    return subTags.filter((tag) =>
      getArchiveCategoryDepth(categoryDepths, tag.category) >= 2 &&
      archives.some((archive) => archive.sub_tag_id === tag.id)
    );
  }, [archives, categoryDepths, subTags]);

  const visibleGroupTags = useMemo(() => {
    if (!activeSubTag || getArchiveCategoryDepth(categoryDepths, activeCategory) < 3) return [];

    return groupTags.filter((tag) => {
      if (tag.sub_tag_id !== activeSubTag) return false;

      return archives.some(
        (archive) =>
          archive.sub_tag_id === activeSubTag &&
          archive.group_tag_id === tag.id &&
          publicArchiveIds.has(archive.id)
      );
    });
  }, [activeCategory, activeSubTag, archives, categoryDepths, groupTags, publicArchiveIds]);

  const statsMap = useMemo(() => {
    const map: Record<string, UserSpaceArchiveStats> = {};

    records.forEach((record) => {
      if (!map[record.archive_id]) {
        map[record.archive_id] = {
          count: 0,
          latest: record,
          hasHelp: false,
        };
      }

      map[record.archive_id].count += 1;

      if (record.status_tag === "resolved") map[record.archive_id].hasResolved = true;
      if (record.status_tag === "help" || record.status === "help") {
        map[record.archive_id].hasHelp = true;
      }

      if (
        new Date(record.record_time).getTime() >
        new Date(map[record.archive_id].latest.record_time).getTime()
      ) {
        map[record.archive_id].latest = record;
      }
    });

    return map;
  }, [records]);

  const coverMap = useMemo(() => {
    const map: Record<string, string> = {};

    records.forEach((record) => {
      if (map[record.archive_id]) return;

      const media = record.media || [];
      if (media.length > 0) {
        const primaryMedia = media.find(
          (media) => media.url && record.primary_image_url && media.url === record.primary_image_url
        );
        const previewUrl = getMediaPreviewUrl(primaryMedia || media[0]);
        if (previewUrl) {
          map[record.archive_id] = previewUrl;
          return;
        }
      }

      if (record.display_primary_image_url) {
        map[record.archive_id] = record.display_primary_image_url;
      }
    });

    return map;
  }, [records]);

  const filteredArchives = useMemo(() => {
    return archives.filter((archive) => {
      if (activeCategory !== "all" && archive.category !== activeCategory) {
        return false;
      }

      if (activeSubTag && archive.sub_tag_id !== activeSubTag) {
        return false;
      }

      if (activeGroupTag && archive.group_tag_id !== activeGroupTag) {
        return false;
      }

      return true;
    });
  }, [archives, activeCategory, activeSubTag, activeGroupTag]);

  function selectCategory(category: Category) {
    setActiveCategory(category);
    setActiveSubTag(null);
    setActiveGroupTag(null);
  }

  function selectSubTag(tag: UserSpaceTag) {
    setActiveCategory((tag.category || "plant") as ArchiveCategory);
    setActiveSubTag(tag.id);
    setActiveGroupTag(null);
  }

  function selectGroupTag(tagId: string) {
    setActiveGroupTag((current) => (current === tagId ? null : tagId));
  }

  async function toggleUserFollow() {
    if (!viewerId) {
      onLogin(buildLoginHref(getCurrentInternalPath()));
      return;
    }
    if (viewerId === userId || followBusy) return;

    setFollowBusy(true);
    if (isFollowingUser) {
      const { error } = await supabase
        .from("follows")
        .delete()
        .eq("follower_id", viewerId)
        .eq("following_id", userId);
      setFollowBusy(false);
      if (error) {
        showToast(t.profile.public_profile.unfollow_failed);
        return;
      }
      setIsFollowingUser(false);
      setFollowers(n => n === null ? null : Math.max(0,n-1));
      return;
    }

    const { error } = await supabase.from("follows").insert({
      follower_id: viewerId,
      following_id: userId,
    });
    setFollowBusy(false);
    if (error) {
      showToast(t.profile.public_profile.follow_failed);
      return;
    }
    setIsFollowingUser(true);
    setFollowers(n => n === null ? null : n+1);
  }

  const visibleCards = authorCards?.owner === userId && authorCards.viewer === viewerId ? authorCards.cards : null;
  const adoptedCards = visibleCards?.filter(card => card.helpfulCount > 0) ?? [];
  const adoptionCount = sources && visibleCards
    ? sources.length + adoptedCards.reduce((sum, card) => sum + card.helpfulCount, 0)
    : null;

  return (
    <main data-desktop-collection=""
      style={{
        maxWidth: 1240,
        margin: "0 auto",
        padding: onBack ? "20px 16px 48px" : "4px 16px 48px",
      }}
    >
      <UserSpaceHeader onBack={onBack}
        username={username}
        avatarUrl={avatarUrl}
        isSelf={viewerId === userId}
        isFollowing={isFollowingUser}
        followBusy={followBusy}
        onToggleFollow={() => void toggleUserFollow()}
      />
      <nav data-web-primary-rail="user" aria-label={language === "zh" ? "用户空间" : "User space"} style={{display:"grid",gridTemplateColumns:"repeat(4,max-content)",justifyContent:"space-around",overflowX:"auto",gap:6,margin:onBack ? "12px 0" : "3px 0 8px"}}>
        {(["info","projects","experience","videos"] as const).map(key => <button type="button" key={key} aria-pressed={section === key} onClick={() => setSection(key)} style={{whiteSpace:"nowrap",padding:"8px 3px",background:"transparent",border:0,borderBottom:section === key ? "2px solid #4f7252" : "2px solid transparent",color:section === key ? "#284e36" : "#586454",fontWeight:section === key ? 700 : 400}}>{language === "zh" ? ({info:"用户信息",projects:"项目",experience:"经验卡",videos:"媒体库"}[key]) : ({info:"Profile",projects:"Projects",experience:"Cards",videos:"Media library"}[key])}{key !== "info" && ` ${({projects:archives.length,experience:visibleCards?.length,videos:videoCount}[key]) ?? "…"}`}</button>)}
      </nav>
      {section === "info" ? (
        <>
        <section className={info.panel} data-web-profile={!mobileMode || undefined}>
          <div className={info.field}>
            <span className={info.icon}><UiIcon name="user" size={20} /></span>
            <span>{language === "zh" ? "用户名：" : "Name:"}</span>
            <strong style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
              {username || "—"}
              {!onBack && viewerId !== userId && <button type="button" aria-pressed={isFollowingUser}
                disabled={followBusy} onClick={() => void toggleUserFollow()}
                style={{display:"inline-flex",alignItems:"center",gap:4,border:"1px solid #d4e4cd",background:"#eff6ea",color:"#386239",fontSize:13,padding:"5px 10px",borderRadius:16,cursor:"pointer"}}>
                <UiIcon name={isFollowingUser ? "user-check" : "follow"} size={15}/>
                {isFollowingUser ? (language==="zh"?"已关注":"Following") : t.profile.public_profile.follow}
              </button>}
            </strong>
          </div>
          <div className={info.field}>
            <span className={info.icon}>
              <UiIcon name="location" size={20} />
            </span>
            <span>{language === "zh" ? "地址：" : "Location:"}</span>
            <span>{region || (language === "zh" ? "地区未填写" : "Location not provided")}</span>
          </div>
          <div className={info.stats}>
            {([
              ["users", following, language === "zh" ? "关注" : "Following"],
              ["user", followers, language === "zh" ? "被关注" : "Followers"],
              ["check", adoptionCount, language === "zh" ? "被采纳" : "Adoptions"],
            ] as const).map(([icon, count, label]) => (
              <div key={icon}>
                <span className={info.icon}><UiIcon name={icon} size={20} /></span>
                <strong>{count ?? "—"}</strong>
                <span>{label}</span>
              </div>
            ))}
          </div>
          <details className={info.group}>
            <summary>
              <UiIcon name="bookmark" size={19} />
              {language === "zh" ? "被采纳的经验" : "Adopted experiences"} ({visibleCards ? adoptedCards.length : "—"})
              <UiIcon name="chevron-down" size={18} />
            </summary>
            {adoptedCards.map(card => (
              <InternalLink key={card.id} href={`/experience-cards/${card.id}`} className={info.link}>
                <UiIcon name="record" size={19} />
                <span>{card.title} ({card.helpfulCount})</span>
                <UiIcon name="chevron-right" size={16} />
              </InternalLink>
            ))}
            {visibleCards && !adoptedCards.length && <p>{language === "zh" ? "暂无被采纳的经验" : "No adopted experiences yet"}</p>}
          </details>
          {sources && sources.length > 0 && (
            <details className={info.group}>
              <summary>
                <UiIcon name="comment" size={19} />
                {language === "zh" ? "被采纳的建议" : "Accepted suggestions"} ({sources.length})
                <UiIcon name="chevron-down" size={18} />
              </summary>
              {sources.map(source => (
                <InternalLink key={source.id} href={source.href} className={info.link}>
                  <UiIcon name="record" size={19} />
                  <span>{source.title}</span>
                  <UiIcon name="chevron-right" size={16} />
                </InternalLink>
              ))}
            </details>
          )}
        </section>
        {publicMarket?.owner === userId && publicMarket.items.length > 0 ? (
          <section aria-label={language === "zh" ? "集市发布" : "Market listings"} style={{ marginTop: 16 }}>
            <h2 style={{ margin: "0 0 10px", color: "#30462f", fontSize: 17 }}>{language === "zh" ? "集市发布" : "Market listings"}（{marketCount ?? publicMarket.items.length}）</h2>
            <div className="ls-resource-grid" style={mobileMarketListStyle}>
              {publicMarket.items.map(item => <MobileMarketFeedCard key={item.id} item={item}
                profile={publicMarket.profiles.get(item.user_id)} currentUserId={viewerId} online
                onChanged={refreshPublicMarket} />)}
            </div>
          </section>
        ) : null}
        </>
      ) : section === "projects" ? <>
      <UserSpaceFilters
        activeCategory={activeCategory}
        activeSubTag={activeSubTag}
        activeGroupTag={activeGroupTag}
        visibleSubTags={visibleSubTags}
        visibleGroupTags={visibleGroupTags}
        visibleCategories={Array.from(new Set(archives.map((archive) => archive.category).filter(Boolean))) as string[]}
        onSelectCategory={selectCategory}
        onSelectSubTag={selectSubTag}
        onSelectGroupTag={selectGroupTag}
        onClearGroupTag={() => setActiveGroupTag(null)}
      />
      <UserSpaceArchiveList
        archives={filteredArchives}
        subTags={subTags}
        groupTags={groupTags}
        statsMap={statsMap}
        coverMap={coverMap}
        archiveFollowerCounts={archiveFollowerCounts}
        categoryDepths={categoryDepths}
      />
      </> : section === "experience" ? (
        authorCards?.owner === userId && authorCards.viewer === viewerId ? <PublicExperienceGallery items={authorCards.cards} showCategoryBadge /> : <p>{language === "zh" ? "加载中…" : "Loading…"}</p>
      ) : publicVideos?.owner === userId ? <PublicVideoCardGallery viewerId={viewerId} language={language} items={publicVideos.cards} /> : <p>{language === "zh" ? "加载中…" : "Loading…"}</p>}
    </main>
  );
}
