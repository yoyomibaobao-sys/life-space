"use client";

import Link from "@/components/navigation/InternalLink";
import styles from "@/components/experience-card/PublicExperienceFeed.module.css";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type Dispatch, type SetStateAction } from "react";
import { Capacitor, SystemBars } from "@capacitor/core";
import { StatusBar } from "@capacitor/status-bar";
import { APP_STATUS_BAR_DARK, APP_STATUS_BAR_LIGHT, setAppStatusBarTheme } from "@/components/StatusBarTheme";
import GuardedRecordImage from "@/components/archive-detail/GuardedRecordImage";
import UiIcon from "@/components/ui/UiIcon";
import {
  buildExperienceCardVideoScenes,
  getExperienceCardVideoDuration,
  type ExperienceCardVideoImageSelection,
} from "@/lib/experience-card-video";
import type { ExperienceCardDetail } from "@/lib/experience-card-types";
import { useWeb } from "@/components/ui/WebCards";
import { useLanguage } from "@/lib/i18n/useLanguage";
import type { ArchiveDetailArchive, RecordItem } from "@/lib/archive-detail-types";
import {
  buildProjectPlaybackScenes, projectPlaybackImageWindow, projectPlaybackIndex,
  projectPlaybackPeriods, projectPlaybackRecords, projectPlaybackTimeline, selectProjectPlaybackRecords,
  type PlaybackCycle,
} from "@/lib/project-record-playback";
import { formatCompactPlaybackDuration } from "@/lib/experience-card-playback";
import { loadCompleteProjectPlaybackRecords } from "@/lib/cloud-archive-detail";

function usePlaybackTimer(active: boolean, paused: boolean, seeking: boolean, duration: number, setPlayhead: Dispatch<SetStateAction<number>>, loop = true) {
  useEffect(() => {
    if (!active || paused || seeking || duration <= 0) return;
    const timer = window.setInterval(() => {
      setPlayhead(time => loop ? (time + 0.1) % duration : Math.min(duration, time + 0.1));
    }, 100);
    return () => window.clearInterval(timer);
  }, [active, paused, seeking, duration, setPlayhead, loop]);
}

export function getPublicPlaybackSelection(detail: ExperienceCardDetail) {
  const mediaIds = detail.card.playback_media_ids;
  if (!Array.isArray(mediaIds)) return undefined;
  const selected = new Set(mediaIds);

  return Object.fromEntries(
    detail.records.map((record) => [
      record.id,
      record.media
        .filter((media) => selected.has(media.id))
        .map((media) => media.display_url || media.display_thumb_url || "")
        .filter(Boolean),
    ])
  ) as ExperienceCardVideoImageSelection;
}

export function useExperienceFullscreen(fullscreen: boolean) {
  useEffect(() => {
    if (!fullscreen) return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    setAppStatusBarTheme(APP_STATUS_BAR_DARK);
    return () => {
      document.body.style.overflow = overflow;
      setAppStatusBarTheme(APP_STATUS_BAR_LIGHT);
    };
  }, [fullscreen]);

  useEffect(() => {
    if (!fullscreen || !Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "android") return;
    // On pre-edge-to-edge Android, hiding icons alone still reserves the notch inset.
    const version = Number(navigator.userAgent.match(/Android\s+(\d+)/i)?.[1] || 0);
    const overlay = version > 0 && version < 15 && Capacitor.isPluginAvailable("StatusBar");
    if (overlay) void StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
    void SystemBars.hide().catch(() => {});
    return () => {
      void SystemBars.show().catch(() => {});
      if (overlay) void StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {});
    };
  }, [fullscreen]);
}

function useImmersivePlayback(fullscreen: boolean, paused: boolean, finished: boolean, seeking: boolean) {
  useEffect(() => {
    if (!fullscreen || paused || finished || seeking || Capacitor.getPlatform() !== "android") return;
    // Android can reveal system bars after handling the touch that resumes playback.
    let timer: number;
    const restoreImmersion = () => {
      window.clearTimeout(timer);
      if (!document.hidden) timer = window.setTimeout(() => {
        void SystemBars.hide().catch(() => {});
      }, 250);
    };
    restoreImmersion();
    window.addEventListener("focus", restoreImmersion);
    document.addEventListener("visibilitychange", restoreImmersion);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", restoreImmersion);
      document.removeEventListener("visibilitychange", restoreImmersion);
    };
  }, [fullscreen, paused, finished, seeking]);
}

function ExperienceStage({ children, label, toggle, style }: {
  children: React.ReactNode; label: string; toggle: () => void; style: CSSProperties;
}) {
  return <button type="button" aria-label={label} onClick={toggle} style={style}>{children}</button>;
}

function ExperienceProgress({ fullscreen, zh, playhead, duration, setPlayhead, setSeeking, lightText }: {
  fullscreen: boolean; zh: boolean; playhead: number; duration: number; lightText: boolean;
  setPlayhead: (value: number) => void; setSeeking: (value: boolean) => void;
}) {
  return (
      <div style={fullscreen ? { ...fullscreenProgressTrackStyle, display: "flex", alignItems: "center", gap: 10, background: "transparent" } : { display: "contents" }}>
        <input type="range" aria-label={zh ? "播放进度" : "Playback position"} min={0} max={duration || 1} step={0.01} value={Math.min(playhead, duration)}
          disabled={!duration} onChange={event => setPlayhead(event.currentTarget.valueAsNumber)}
          onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); setSeeking(true); }}
          onLostPointerCapture={() => setSeeking(false)} onPointerCancel={() => setSeeking(false)}
          style={fullscreen ? { flex: 1, minWidth: 0, height: "100%", touchAction: "none", margin: 0, accentColor: fullscreenProgressTrackStyle.accentColor } : { width: "100%", accentColor: "#648c60", touchAction: "none", margin: 0 }} />
        {fullscreen && <span style={{ flexShrink: 0, whiteSpace: "nowrap", fontSize: 13, fontVariantNumeric: "tabular-nums",
          color: lightText ? "#fff" : "#304530", textShadow: lightText ? subtitleShadow : "none" }}>
          {formatCompactPlaybackDuration(playhead)} / {formatCompactPlaybackDuration(duration)}
        </span>}
      </div>
  );
}

function experienceImageLabel(scenes: ReadonlyArray<{ imageIndex: number | null; imageCount: number }>, position: number) {
  const total = scenes[position]?.imageCount;
  if (!total) return null;
  // Derive from the timeline so seeking backwards and looping cannot retain a later image.
  for (let i = position; i >= 0; i--) {
    const index = scenes[i].imageIndex;
    if (index !== null) return (index + 1) + "/" + total;
  }
  return null;
}

export default function PublicExperiencePlayer({
  detail,
  active,
  fullscreen = false,
  showMeta = true,
  previewScenes,
}: {
  previewScenes?: ReturnType<typeof buildExperienceCardVideoScenes>;
  detail: ExperienceCardDetail;
  active: boolean;
  fullscreen?: boolean;
  showMeta?: boolean;
}) {
  const { language, t } = useLanguage();
  const web = useWeb();
  const appFullscreen = fullscreen && !web;
  const appPreview = !fullscreen && !showMeta && !web;
  const captionBackground = appFullscreen || appPreview;
  const [playhead, setPlayhead] = useState(0);
  const [seeking, setSeeking] = useState(false);
  const [paused, setPaused] = useState(false);
  const scenes = useMemo(
    () => previewScenes ??
      buildExperienceCardVideoScenes(
        detail,
        getPublicPlaybackSelection(detail),
        undefined,
        "life-space.uk",
        language
      ),
    [detail, language, previewScenes]
  );
  const duration = useMemo(() => getExperienceCardVideoDuration(scenes), [scenes]);
  let remaining = playhead;
  const scenePosition = scenes.findIndex((scene, index) => {
    if (remaining < scene.duration || index === scenes.length - 1) return true;
    remaining -= scene.duration;
    return false;
  });
  const currentScene = scenes[scenePosition];
  const imageLabel = useMemo(() => appFullscreen ? experienceImageLabel(scenes, scenePosition) : null,
    [appFullscreen, scenes, scenePosition]);
  const progress = duration > 0 ? Math.min(1, playhead / duration) : 0;

  usePlaybackTimer(active, paused, seeking, duration, setPlayhead);
  useImmersivePlayback(fullscreen && active, paused, false, seeking);

  if (!currentScene) return null;

  return (
    <article className={fullscreen ? styles.fullscreenPlayer : undefined} style={fullscreen ? fullscreenPlayerShellStyle : showMeta ? playerShellStyle : { ...playerShellStyle, margin: 0, width: "100%", position: "relative" }} aria-label={detail.card.title}>
      <ExperienceStage toggle={() => setPaused(value => !value)} label={paused ? t.experience.play : t.experience.pause}
        style={fullscreen ? fullscreenStageButtonStyle : showMeta ? stageButtonStyle : { ...stageButtonStyle, maxHeight: "none", borderRadius: 0, boxShadow: "none" }}>
        {currentScene.imageUrl ? (
          <GuardedRecordImage
            src={currentScene.imageUrl}
            alt=""
            style={sceneImageStyle} className={fullscreen ? styles.fullscreenPhoto : undefined}
          />
        ) : null}
        {!fullscreen && currentScene.kind === "outro" ? <span style={outroShadeStyle} /> : null}
        {currentScene.kind === "intro" ? (
          <span style={{ ...introStyle, color: "#fff", fontWeight: 400, padding: 6, textShadow: subtitleShadow }}>
            <span style={captionBackground ? {...introBrandStyle,...localCaptionStyle,justifySelf:"center"} : introBrandStyle}>{currentScene.subtitle}</span>
            <strong style={{ ...introTitleStyle, fontWeight: 500, ...(captionBackground ? {...localCaptionStyle,justifySelf:"center"} : {}) }}>{currentScene.title}</strong>
            <span style={{ ...introAuthorStyle, opacity: 1, ...(captionBackground ? {...localCaptionStyle,justifySelf:"center"} : {}) }}>{currentScene.text}</span>
          </span>
        ) : currentScene.kind === "outro" ? (
          <span style={{...introStyle, background:"transparent", color:"#fff", padding:6, textShadow:"0 1px 2px #101710, 0 0 3px #101710, 0 0 1px #101710"}}>
            <strong style={captionBackground ? {...introTitleStyle,...localCaptionStyle,justifySelf:"center"} : introTitleStyle}>{currentScene.title}</strong>
            <span style={captionBackground ? {...introAuthorStyle,...localCaptionStyle,justifySelf:"center"} : introAuthorStyle}>{currentScene.text}</span>
            {currentScene.subtitle ? <span style={appPreview ? { ...introBrandStyle, ...localCaptionStyle, justifySelf: "center" } : introBrandStyle}>{currentScene.subtitle}</span> : null}
          </span>
        ) : (
          <span style={fullscreen ? fullscreenRecordCaptionStyle : recordCaptionStyle}>
            <span data-app-experience-date={!fullscreen && !showMeta || undefined} style={{...(appFullscreen ? fullscreenDateStyle : recordDateStyle),display:"flex",justifyContent:"space-between",gap:12}}><span style={captionBackground ? localCaptionStyle : undefined}>{currentScene.date}</span><span style={appPreview && currentScene.imageIndex !== null ? localCaptionStyle : undefined}>{!appFullscreen && currentScene.imageIndex !== null && `${currentScene.imageIndex + 1}/${currentScene.imageCount}`}</span></span>
            {currentScene.text ? (
              <span data-app-experience-caption={!fullscreen && !showMeta || undefined} style={captionBackground ? {...recordTextStyle, ...localCaptionStyle} : recordTextStyle}>{currentScene.text}</span>
            ) : null}
            {currentScene.tags.length > 0 ? (
              <span style={tagRowStyle}>
                {currentScene.tags.map((tag) => (
                  <span key={tag} data-app-experience-tag={appPreview || undefined} style={captionBackground ? {...tagStyle,background:"rgba(25,35,25,.22)"} : tagStyle}>{tag}</span>
                ))}
              </span>
            ) : null}
          </span>
        )}

        {paused ? (
          <span style={fullscreen ? fullscreenPausedBadgeStyle : pausedBadgeStyle}>
            <UiIcon name="record" size={18} /> {t.experience.paused}
          </span>
        ) : null}
      </ExperienceStage>

        {(appFullscreen || currentScene.kind === "record" || (fullscreen && currentScene.kind === "intro")) ? (
          <span data-app-experience-heading={!fullscreen && !showMeta || undefined} style={fullscreen ? fullscreenHeadingStyle : { ...fullscreenHeadingStyle, left: 12, top: 12, right: showMeta ? 12 : 62 }}>
            {!fullscreen && currentScene.kind !== "outro" && <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", ...(captionBackground ? localCaptionStyle : {}) }}>{detail.author?.username || t.experience.default_user} · {detail.card.title}</span>}
            {appFullscreen ? imageLabel && (
              <span data-experience-image-count style={{ ...localCaptionStyle, marginLeft: "auto", flexShrink: 0, whiteSpace: "nowrap", fontSize: 14, fontVariantNumeric: "tabular-nums" }}>
                {imageLabel}
              </span>
            ) : currentScene.kind !== "record" && currentScene.imageCount > 0 ? <span style={{ flexShrink: 0 }}>{language === "en" ? `${currentScene.imageCount} photos` : `共${currentScene.imageCount}张`}</span> : null}
          </span>
        ) : null}

      {fullscreen ? (
        <ExperienceProgress fullscreen zh={language === "zh"} playhead={playhead} duration={duration}
          setPlayhead={setPlayhead} setSeeking={setSeeking} lightText />
      ) : <span style={showMeta ? progressTrackStyle : { ...progressTrackStyle, position: "absolute", bottom: 0, left: 0, right: 0, margin: 0 }}>
        <span style={{ ...progressFillStyle, width: `${progress * 100}%` }} />
      </span>}

      {!fullscreen && showMeta ? <div style={metaStyle}>
        <div style={{ minWidth: 0 }}>
          <strong style={titleStyle}>{detail.card.title}</strong>
          <span style={authorStyle}>
            <Link href={`/user/${detail.card.user_id}`} style={{color:"inherit",textDecoration:"none"}}>{detail.author?.username || t.experience.default_user}</Link>
            {detail.archive.title ? ` · ${detail.archive.title}` : ""}
          </span>
        </div>
        <Link href={`/experience-cards/${detail.card.id}`} style={detailLinkStyle}>
          {t.experience.view_details}
        </Link>
      </div> : null}
    </article>
  );
}

/** Project playback uses the existing scene timing, guarded image renderer and caption styles.
 * It never creates an experience card, a cover, or a video asset. */
export function ProjectRecordPlayback({ archive, records, cycles, cycleEnabled, owner, language, onClose, cloudPlayback = false }: {
  archive: ArchiveDetailArchive; records: RecordItem[]; cycles: PlaybackCycle[];
  cycleEnabled: boolean; owner: boolean; language: string; onClose: () => void;
  cloudPlayback?: boolean;
}) {
  const zh = language === "zh";
  const dialog = useRef<HTMLDialogElement>(null);
  const initialRecords = useRef(records);
  const [fetchedRecords, setFetchedRecords] = useState<RecordItem[] | null>(null);
  const [loadStatus, setLoadStatus] = useState<"checking" | "ready" | "error">(cloudPlayback ? "checking" : "ready");
  useEffect(() => {
    if (!cloudPlayback) return;
    const controller = new AbortController();
    setLoadStatus("checking");
    const timeout = window.setTimeout(() => { setLoadStatus("error"); controller.abort(); }, 30000);
    void loadCompleteProjectPlaybackRecords(archive, owner, projectPlaybackRecords(initialRecords.current, owner), controller.signal)
      .then(rows => { if (!controller.signal.aborted) { setFetchedRecords(rows); setLoadStatus("ready"); } })
      .catch(() => { if (!controller.signal.aborted) setLoadStatus("error"); })
      .finally(() => window.clearTimeout(timeout));
    return () => { window.clearTimeout(timeout); controller.abort(); };
  }, [archive.id, archive.user_id, owner, cloudPlayback]);
  const permitted = useMemo(() => projectPlaybackRecords(fetchedRecords ?? records, owner), [fetchedRecords, records, owner]);
  const periods = useMemo(() => projectPlaybackPeriods(cycles, permitted, cycleEnabled, language), [cycles, permitted, cycleEnabled, language]);
  const [periodId, setPeriodId] = useState(() => periods[0]?.id || "");
  const period = periods.find(p => p.id === periodId) || periods[0];
  const selected = useMemo(() => selectProjectPlaybackRecords(permitted, cycles, period?.id || ""), [permitted, cycles, period?.id]);
  const timelineStart = permitted[0]?.record_time || null;
  const scenes = useMemo(() => loadStatus === "ready" ? buildProjectPlaybackScenes(archive, selected, timelineStart, language) : [], [archive, selected, timelineStart, language, loadStatus]);
  const { duration, ends } = useMemo(() => projectPlaybackTimeline(scenes), [scenes]);
  const [playhead, setPlayhead] = useState(0);
  const [paused, setPaused] = useState(true);
  const [seeking, setSeeking] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [ready, setReady] = useState<Record<string, boolean>>({});
  const index = projectPlaybackIndex(ends, playhead);
  const scene = scenes[index];
  const imageWindow = useMemo(() => projectPlaybackImageWindow(scenes, index), [scenes, index]);
  const currentUrl = scene?.image ? (fullscreen ? scene.image.full : scene.image.thumb) : "";
  const finished = duration > 0 && playhead >= duration;
  const waiting = Boolean(currentUrl && !ready[currentUrl]);

  useExperienceFullscreen(fullscreen);
  useImmersivePlayback(fullscreen, paused, finished, seeking);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (typeof el.showModal === "function") el.showModal();
    else el.setAttribute("open", "");
    return () => { if (el.open && typeof el.close === "function") el.close(); };
  }, []);
  useEffect(() => {
    if (!currentUrl || !waiting) return;
    // An unavailable image must not permanently stall the whole timeline.
    const timer = window.setTimeout(() => setReady(old => ({ ...old, [currentUrl]: true })), 8000);
    return () => window.clearTimeout(timer);
  }, [currentUrl, waiting]);
  useEffect(() => {
    const retained = new Set(imageWindow.map(image => image.thumb));
    if (currentUrl) retained.add(currentUrl);
    setReady(old => {
      const next = Object.fromEntries(Object.entries(old).filter(([url]) => retained.has(url)));
      return Object.keys(next).length === Object.keys(old).length ? old : next;
    });
  }, [imageWindow, currentUrl]);
  usePlaybackTimer(!waiting && !finished, paused, seeking, duration, setPlayhead, false);
  function togglePlay() {
    if (!duration) return;
    if (finished) { setPlayhead(0); setPaused(false); }
    else setPaused(p => !p);
  }

  return <dialog ref={dialog} data-record-screen={fullscreen || undefined} data-project-record-playback="true" data-mobile-swipe-ignore="true"
    aria-label={zh ? "播放记录" : "Play records"} onCancel={event => { event.preventDefault(); onClose(); }}
    style={{ position: "fixed", inset: fullscreen ? "0" : undefined, width: fullscreen ? "100%" : "min(calc(100% - 24px), 600px)", maxWidth: "none",
      height: fullscreen ? "100%" : undefined, maxHeight: fullscreen ? "100%" : "90dvh", boxSizing: "border-box", overflow: fullscreen ? "hidden" : "auto",
      border: 0, padding: fullscreen ? 0 : 12,
      margin: fullscreen ? 0 : "auto", borderRadius: fullscreen ? 0 : 16, background: fullscreen ? "#101710" : "#fff", color: fullscreen ? "#fff" : "#273327", zIndex: 10000 }}>
    <div style={fullscreen ? fullscreenPlayerShellStyle : { display: "flex", flexDirection: "column", gap: 8 }}>
      <header style={fullscreen ? { position: "absolute", top: "calc(4px + var(--app-safe-area-top, 0px))", left: 10, right: 108, zIndex: 5, display: "flex", alignItems: "center", gap: 8 } : { display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
        {fullscreen && <button type="button" aria-label={zh ? "关闭播放器" : "Close player"} onClick={onClose} className={styles.fullscreenClose} style={{position:"static",flexShrink:0}}><UiIcon name="close" size={20} /></button>}
        {!fullscreen && <strong style={{ flex: 1, minWidth: 0, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" }}>{archive.title}</strong>}
        {cycleEnabled && <select aria-label={zh ? "期次" : "Cycle"} value={period?.id || ""} style={{ maxWidth: "46%", minWidth: 0, padding: 6, borderRadius: 8 }}
          onChange={event => { setPeriodId(event.target.value); setPlayhead(0); setPaused(true); setSeeking(false); setReady({}); }}>
          {periods.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>}
        {!fullscreen && <button type="button" aria-label={zh ? "关闭播放器" : "Close player"} onClick={onClose} style={projectPlaybackButtonStyle}><UiIcon name="close" size={20} /></button>}
      </header>
      <div style={fullscreen ? { position: "absolute", inset: 0 } : { position: "relative", minHeight: 0 }}>
        <ExperienceStage style={{ ...stageButtonStyle, ...(fullscreen ? fullscreenStageButtonStyle : { aspectRatio: "4 / 3", maxHeight: "54dvh" }),
          background: scene?.image ? "#101710" : "#edf2e8", color: scene?.image ? "#fff" : "#304530", boxShadow: "none" }}
          toggle={togglePlay} label={paused || finished ? (zh ? "播放" : "Play") : (zh ? "暂停" : "Pause")}>
          {!fullscreen && scene?.image && (
            <GuardedRecordImage key={scene.image.id} src={scene.image.thumb} alt="" aria-hidden="true"
              style={{ ...sceneImageStyle, filter: "blur(14px)", transform: "scale(1.2)", pointerEvents: "none" }} />
          )}
          {imageWindow.map(image => {
            const visible = image.id === scene?.image?.id;
            const src = visible && fullscreen ? image.full : image.thumb;
            return <GuardedRecordImage key={image.id} src={src} fallbackSrc={image.thumb} alt="" loading="eager"
              className={fullscreen ? styles.fullscreenPhoto : undefined}
              style={{ ...sceneImageStyle, ...(fullscreen ? {} : { objectFit: "contain" }), visibility: visible ? "visible" : "hidden", pointerEvents: "none" }}
              onLoad={() => setReady(old => old[src] ? old : { ...old, [src]: true })}
              onError={() => setReady(old => old[src] ? old : { ...old, [src]: true })} />;
          })}
          {scene ? scene.image ? (
            <span style={fullscreen ? fullscreenRecordCaptionStyle : { ...recordCaptionStyle, left: 12, right: 12, padding: 0, bottom: 12, gap: 3 }}>
              <span style={{ ...(fullscreen ? fullscreenDateStyle : recordDateStyle), ...localCaptionStyle }}>{scene.date}</span>
              {scene.text && <span style={{ ...recordTextStyle, ...localCaptionStyle, ...(!fullscreen && compactRecordStyle) }}>{scene.text}</span>}
            </span>
          ) : (
            <span style={{ display: "grid", placeContent: "center", gap: 12, padding: fullscreen ? "55px 20px 80px" : 20, textAlign: "center", height: "100%", boxSizing: "border-box" }}>
              <span style={fullscreen ? fullscreenDateStyle : recordDateStyle}>{scene.date}</span>
              <span style={{ ...recordTextStyle, ...(!fullscreen && compactRecordStyle), overflowWrap: "anywhere" }}>{scene.text}</span>
            </span>
          ) : <span role="status" style={{ display: "grid", placeContent: "center", height: "100%" }}>{loadStatus === "checking" ? (zh ? "正在读取记录…" : "Loading records…") : loadStatus === "error" ? (zh ? "读取失败，请关闭播放器后重试" : "Unable to load. Close and retry.") : (zh ? "本期还没有记录" : "No records in this cycle")}</span>}
          {fullscreen && paused && scene && !finished && <span style={{ ...fullscreenPausedBadgeStyle, top: "calc(54px + var(--app-safe-area-top, 0px))" }}>
            <UiIcon name="record" size={18} /> {zh ? "已暂停" : "Paused"}
          </span>}
        </ExperienceStage>
        <div style={fullscreen ? { ...fullscreenHeadingStyle, justifyContent: "flex-end", alignItems: "center", top: "calc(4px + var(--app-safe-area-top, 0px))", right: 10, zIndex: 5 } : { position: "absolute", top: 8, right: 8, zIndex: 5, display: "flex", alignItems: "center", gap: 8 }}>
          {scene && <span style={fullscreen ? localCaptionStyle : { ...localCaptionStyle, background: "rgba(25,35,25,.48)", color: "#fff", fontSize: 13 }} aria-label={zh ? "页数进度" : "Page progress"}>{index + 1}/{scenes.length}</span>}
          <button type="button" aria-label={fullscreen ? (zh ? "退出全屏" : "Exit fullscreen") : (zh ? "全屏" : "Fullscreen")}
            onClick={() => setFullscreen(value => !value)}
            style={{ ...projectPlaybackButtonStyle, pointerEvents: "auto", display: "grid", placeItems: "center", padding: 0,
              width: fullscreen ? 38 : 34, height: fullscreen ? 38 : 34, color: "#fff", background: "rgba(16,26,21,.48)",
              border: "1px solid rgba(255,255,255,.32)", borderRadius: "50%" }}>
            <UiIcon name={fullscreen ? "player-collapse" : "player-expand"} size={19} />
          </button>
        </div>
      </div>
      <ExperienceProgress fullscreen={fullscreen} zh={zh} playhead={playhead} duration={duration}
        setPlayhead={setPlayhead} setSeeking={setSeeking} lightText={Boolean(scene?.image)} />
      {!fullscreen && <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", alignItems: "center", flexShrink: 0 }}>
        <span style={{ fontSize: 13, whiteSpace: "nowrap" }}>{formatCompactPlaybackDuration(playhead)} / {formatCompactPlaybackDuration(duration)}</span>
        <button type="button" disabled={!duration} aria-label={paused || finished ? (zh ? "播放" : "Play") : (zh ? "暂停" : "Pause")} onClick={togglePlay}
          style={{ ...projectPlaybackButtonStyle, justifySelf: "center", background: "#345d3a", color: "#fff", borderRadius: "50%", width: 40, height: 40, padding: 0, display: "grid", placeItems: "center" }}>
          <UiIcon name={paused || finished ? "player-play" : "player-pause"} size={22} />
        </button>
        {scene && scene.imageCount > 0 && <span style={{ justifySelf: "end", fontSize: 13, whiteSpace: "nowrap" }} aria-label={zh ? "图片进度" : "Image progress"}>{zh ? "图片 " : "Images "}{scene.imageIndex}/{scene.imageCount}</span>}
      </div>}
    </div>
  </dialog>;
}

const compactRecordStyle: CSSProperties = { fontSize: 13, lineHeight: 1.35 };
const projectPlaybackButtonStyle: CSSProperties = { border: 0, cursor: "pointer", background: "transparent", color: "inherit", fontSize: 20, padding: "4px 8px", flexShrink: 0 };

const playerShellStyle: CSSProperties = {
  width: "min(100%, 330px)",
  margin: "0 auto 16px",
  position: "relative",
  scrollSnapAlign: "start",
};
const fullscreenPlayerShellStyle: CSSProperties = {
  position: "relative",
  width: "100%",
  height: "100%",
  margin: 0,
  overflow: "hidden",
  background: "#101710",
};
const stageButtonStyle: CSSProperties = {
  position: "relative",
  width: "100%",
  aspectRatio: "9 / 16",
  maxHeight: "calc(100vh - 190px)",
  display: "block",
  overflow: "hidden",
  border: 0,
  borderRadius: 18,
  background: "linear-gradient(155deg, #344f35, #162417)",
  color: "#fff",
  padding: 0,
  textAlign: "left",
  cursor: "pointer",
  boxShadow: "0 12px 34px rgba(31, 48, 31, 0.18)",
};
const fullscreenStageButtonStyle: CSSProperties = {
  ...stageButtonStyle,
  height: "100%",
  maxHeight: "none",
  aspectRatio: "auto",
  borderRadius: 0,
  boxShadow: "none",
};
const sceneImageStyle: CSSProperties = {
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  objectFit: "cover",
};
const outroShadeStyle: CSSProperties = {
  position: "absolute",
  inset: 0,
  background: "linear-gradient(180deg, rgba(8,17,9,.08) 35%, rgba(8,17,9,.78) 100%)",
};
const introStyle: CSSProperties = {
  position: "absolute",
  inset: "25% 10% auto",
  display: "grid",
  gap: 13,
  textAlign: "center",
  textShadow: "0 2px 12px rgba(0,0,0,.35)",
};
const introBrandStyle: CSSProperties = { fontSize: 13, letterSpacing: 1.2 };
const introTitleStyle: CSSProperties = { fontSize: 27, lineHeight: 1.3 };
const introAuthorStyle: CSSProperties = { fontSize: 14, opacity: 0.9 };
const subtitleShadow = "0 1px 2px rgba(0,0,0,.65), 0 0 4px rgba(0,0,0,.30)";
const recordCaptionStyle: CSSProperties = {
  position: "absolute",
  left: 16,
  right: 16,
  bottom: 18,
  display: "grid",
  gap: 7,
  padding: "6px 9px",
  color: "#fff",
  fontWeight: 400,
  textShadow: subtitleShadow,
  overflowWrap: "anywhere",
};
const fullscreenHeadingStyle: CSSProperties = {
  position: "absolute", top: "calc(10px + var(--app-safe-area-top, 0px))", left: 54, right: 16,
  display: "flex", justifyContent: "space-between", gap: 8,
  fontSize: 13, fontWeight: 400, lineHeight: 1.45,
  textShadow: "0 1px 2px rgba(0,0,0,.6)", color: "rgba(255,255,255,.89)", pointerEvents: "none",
};
const fullscreenRecordCaptionStyle: CSSProperties = {
  ...recordCaptionStyle,
  bottom: "calc(46px + var(--app-safe-area-bottom, 0px))",
  gap: 4,
};
const localCaptionStyle: CSSProperties = { background: "rgba(25,35,25,.22)", borderRadius: 5, padding: "2px 5px", width: "fit-content", maxWidth: "100%" };
const fullscreenDateStyle: CSSProperties = { fontSize: 14, lineHeight: 1.4, opacity: 1 };
const recordDateStyle: CSSProperties = { fontSize: 12, opacity: 0.82 };
const recordTextStyle: CSSProperties = { fontSize: 16, lineHeight: 1.45, whiteSpace: "pre-line" };
const tagRowStyle: CSSProperties = { display: "flex", gap: 6, flexWrap: "wrap" };
const tagStyle: CSSProperties = {
  padding: "3px 7px",
  borderRadius: 999,
  fontSize: 11,
};
const pausedBadgeStyle: CSSProperties = {
  position: "absolute",
  top: 14,
  right: 14,
  display: "inline-flex",
  alignItems: "center",
  gap: 5,
  padding: "6px 9px",
  borderRadius: 999,
  background: "rgba(0,0,0,.48)",
  color: "#fff",
  fontSize: 12,
};
const fullscreenPausedBadgeStyle: CSSProperties = {
  ...pausedBadgeStyle, top: "calc(42px + var(--app-safe-area-top, 0px))", background: "rgba(0,0,0,.18)",
};
const progressTrackStyle: CSSProperties = {
  display: "block",
  height: 3,
  margin: "7px 5px 0",
  overflow: "hidden",
  borderRadius: 999,
  background: "#dfe7dc",
};
const fullscreenProgressTrackStyle: CSSProperties = {
  width: "calc(100% - 24px)", height: 32, touchAction: "none", accentColor: "#476a42",
  position: "absolute",
  left: 12,
  right: 12,
  bottom: "calc(4px + var(--app-safe-area-bottom, 0px))",
  zIndex: 4,
  margin: 0,
  background: "rgba(255,255,255,.28)",
};
const progressFillStyle: CSSProperties = {
  display: "block",
  height: "100%",
  borderRadius: 999,
  background: "#648c60",
  transition: "width .1s linear",
};
const metaStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 12,
  padding: "9px 4px 0",
};
const titleStyle: CSSProperties = {
  display: "block",
  overflow: "hidden",
  color: "#253725",
  fontSize: 15,
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};
const authorStyle: CSSProperties = {
  display: "block",
  marginTop: 3,
  overflow: "hidden",
  color: "#768273",
  fontSize: 12,
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};
const detailLinkStyle: CSSProperties = {
  flexShrink: 0,
  color: "#4f744d",
  fontSize: 13,
  fontWeight: 750,
  textDecoration: "none",
};
