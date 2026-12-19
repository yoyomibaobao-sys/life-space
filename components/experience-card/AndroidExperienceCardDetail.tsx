"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import InternalLink from "@/components/navigation/InternalLink";
import MobilePageHeaderView from "@/components/mobile/MobilePageHeaderView";
import PublicExperiencePlayer, { getPublicPlaybackSelection } from "@/components/experience-card/PublicExperiencePlayer";
import { ExperienceFullscreenDetail } from "@/components/experience-card/PublicExperienceGallery";
import ExperienceCardTimeline from "@/components/experience-card/ExperienceCardTimeline";
import ExperienceCardInteractions from "@/components/experience-card/ExperienceCardInteractions";
import { buildExperienceCardVideoScenes, getExperienceCardVideoDuration } from "@/lib/experience-card-video";
import { formatCompactPlaybackDuration } from "@/lib/experience-card-playback";
import { incrementExperienceCardViewCount, loadExperienceCard } from "@/lib/experience-cards";
import type { ExperienceCardDetail } from "@/lib/experience-card-types";
import { supabase } from "@/lib/supabase";
import { useLanguage } from "@/lib/i18n/useLanguage";

export default function AndroidExperienceCardDetail({
  cardId,
  onBack,
}: {
  cardId: string;
  onBack: () => void;
}) {
  const { language } = useLanguage();
  const [detail, setDetail] = useState<ExperienceCardDetail | null>(null);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [bookmarkTarget, setBookmarkTarget] = useState<HTMLSpanElement | null>(null);
  const [bookmarkCount, setBookmarkCount] = useState<number | null>(null);
  const [viewCount, setViewCount] = useState<number | null>(null);
  const countedViewCardRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([
      loadExperienceCard(cardId),
      supabase.auth.getUser(),
    ]).then(([value, auth]) => {
      if (!active) return;
      setDetail(value);
      setViewCount((current) => current ?? Number(value?.card.view_count || 0));
      if (value?.isPubliclyAvailable && countedViewCardRef.current !== cardId) {
        countedViewCardRef.current = cardId;
        void incrementExperienceCardViewCount(cardId).then((count) => {
          if (active && count !== null) setViewCount(count);
        });
      }
      setViewerId(auth.data.user?.id || null);
      setFailed(!value);
      setLoading(false);
    }).catch(() => {
      if (!active) return;
      setDetail(null);
      setFailed(true);
      setLoading(false);
    });
    return () => { active = false; };
  }, [cardId]);

  const title = detail?.card.title || (language === "zh" ? "经验卡详情" : "Experience details");
  const scenes = useMemo(() => detail ? buildExperienceCardVideoScenes(detail, getPublicPlaybackSelection(detail), undefined, "life-space.uk", language) : [], [detail, language]);
  const days = detail?.records.map(r => Date.parse(r.record_time)).filter(Number.isFinite) ?? [];
  const span = days.length ? 1 + Math.floor((Math.max(...days)-Math.min(...days))/86400000) : 0;

  return (
    <div data-android-shell-page="experience-detail">
      <MobilePageHeaderView
        title={title}
        right={detail && viewerId !== detail.card.user_id ? <span ref={setBookmarkTarget} style={{display:"inline-flex"}} /> : undefined}
        titleText={title}
        showBack
        ariaLabel={language === "zh" ? "返回经验" : "Back to experience"}
        onBack={onBack}
      />
      {loading ? (
        <section style={stateStyle}>{language === "zh" ? "正在加载…" : "Loading…"}</section>
      ) : failed || !detail ? (
        <section style={stateStyle}>{language === "zh" ? "这张经验卡暂时无法加载。" : "This experience card is unavailable."}</section>
      ) : (
        <main style={pageStyle}>
          <section style={heroStyle}>
            <div style={{...metaStyle,display:"flex",alignItems:"center",gap:4,whiteSpace:"nowrap"}}>
              <InternalLink href={`/user/${detail.card.user_id}`} style={metaLinkStyle}>{detail.author?.username || (language === "zh" ? "用户" : "User")}</InternalLink>
              <span>·</span><InternalLink href={`/archive/${detail.archive.id}`} style={metaLinkStyle}>{detail.archive.title}</InternalLink>
              {(detail.archive.system_name || detail.archive.species_name_snapshot) ? <><span>·</span><InternalLink href={detail.archive.category === "plant" && detail.archive.species_id ? `/plant/${detail.archive.species_id}` : `/discover/search?type=projects&category=${encodeURIComponent(detail.archive.category || "")}&name=${encodeURIComponent(detail.archive.system_name || detail.archive.species_name_snapshot || "")}`} style={metaLinkStyle}>{detail.archive.system_name || detail.archive.species_name_snapshot}</InternalLink></> : null}
            </div>
            <div style={metaStyle}>{language === "zh" ? "浏览 " : "Views "}{viewCount ?? Number(detail.card.view_count || 0)} · {language === "zh" ? "关注 " : "Follows "}{bookmarkCount ?? "—"} · <span style={{whiteSpace:"nowrap"}}>{language === "zh" ? "时长 " : "Duration "}{formatCompactPlaybackDuration(getExperienceCardVideoDuration(scenes))}</span> · {(scenes[0]?.imageCount ?? 0)}{language === "zh" ? "张" : " photos"} · {span}{language === "zh" ? "天" : " days"}</div>
            {detail.card.description ? <p style={descriptionStyle}>{detail.card.description}</p> : null}
          </section>

          <div
            style={playerWrapStyle}
            role="button"
            tabIndex={0}
            aria-label={language === "zh" ? "点击画面全屏" : "Open full screen"}
            onClick={() => setFullscreen(true)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                setFullscreen(true);
              }
            }}
          >
            <PublicExperiencePlayer detail={detail} active showMeta={false} />
          </div>

          <section style={sectionStyle}>
            <h2 style={sectionTitleStyle}>{language === "zh" ? "记录过程" : "Timeline"}</h2>
            <ExperienceCardTimeline archive={detail.archive} records={detail.records} />
          </section>

          <ExperienceCardInteractions
            cardId={detail.card.id}
            cardOwnerId={detail.card.user_id}
            currentUserId={viewerId}
            isPublic={detail.isPubliclyAvailable}
            androidDetail
            bookmarkTarget={bookmarkTarget}
            onBookmarkCountChange={setBookmarkCount}
          />
        </main>
      )}
      {fullscreen && detail ? (
        <ExperienceFullscreenDetail detail={detail} onClose={() => setFullscreen(false)} />
      ) : null}
    </div>
  );
}

const pageStyle: CSSProperties = {
  padding: "10px 12px calc(84px + var(--app-safe-area-bottom, 0px))",
  background: "#f6f8f3",
  minHeight: "100vh",
};

const stateStyle: CSSProperties = {
  margin: 14,
  padding: 18,
  borderRadius: 15,
  background: "#fff",
  color: "#667163",
  textAlign: "center",
};

const heroStyle: CSSProperties = {
  marginBottom: 12,
  padding: "14px 14px 12px",
  border: "1px solid #e3eadf",
  borderRadius: 16,
  background: "#fff",
};

const metaLinkStyle: CSSProperties = { color: "#52794c", fontWeight: 650, overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 };

const metaStyle: CSSProperties = {
  marginTop: 5,
  color: "#758070",
  fontSize: 13,
};

const descriptionStyle: CSSProperties = {
  margin: "10px 0 0",
  color: "#40503d",
  fontSize: 14,
  lineHeight: 1.65,
  whiteSpace: "pre-wrap",
};

const sectionStyle: CSSProperties = {
  marginTop: 12,
  padding: 14,
  border: "1px solid #e3eadf",
  borderRadius: 16,
  background: "#fff",
};

const sectionTitleStyle: CSSProperties = {
  margin: "0 0 12px",
  color: "#2f422e",
  fontSize: 16,
  fontWeight: 850,
};

const playerWrapStyle: CSSProperties = {
  position: "relative",
  cursor: "pointer",
};
