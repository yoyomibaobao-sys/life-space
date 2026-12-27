"use client";
import { useContext, useState, type ReactNode } from "react";
import InternalLink from "@/components/navigation/InternalLink";
import ProjectMetaLine from "@/components/ui/ProjectMetaLine";
import UiIcon, { type UiIconName } from "@/components/ui/UiIcon";
import { AppCardContext, compactCategory } from "@/components/ui/AppCardContext";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { EndedMark, HelpMark, useWeb } from "@/components/ui/WebCards";
import InlineRecordSummary from "@/components/ui/InlineRecordSummary";
import vertical from "@/components/ui/VerticalFeedCard.module.css";
import feed from "@/components/discover/DiscoverProjectFeed.module.css";
import tile from "./FollowTile.module.css";

type Project = {
  id: string;
  title: string;
  ownerName: string;
  ownerId: string;
  ownerRegion: string;
  categoryLabel: string;
  categoryIcon: UiIconName;
  latestNote: string;
  latestRecordTime: string | null;
  recordCount: number;
  durationDays: number | null;
  followerCount: number;
  ended?: boolean;
  statusLabel: string;
  statusKind: "normal" | "resolved" | "help" | "ended";
  displaySystemName: string;
  subTagName?: string;
  groupTagName?: string;
  coverUrl: string | null;
  thumbnailUrl?: string | null;
};
export default function FollowProjectTile({
  item,
  unread,
  onOpen,
  actions,
}: {
  item: Project;
  unread: boolean;
  onOpen: () => void;
  actions?: ReactNode;
}) {
  const endLabel = useLanguage().t.archive_workspace.ended;
  const web = useWeb();
  const app = useContext(AppCardContext);
  const [failed, setFailed] = useState<string | null>(null);
  const url = item.thumbnailUrl || item.coverUrl;
  const context = [item.displaySystemName, item.subTagName, item.groupTagName]
    .filter(Boolean)
    .join(" · ");
  return (
    <article
      title={[item.title, context].filter(Boolean).join(" · ")}
      className={tile.wrap}
      onClick={(event) => {
        if (
          !(event.target as HTMLElement).closest("a,button,[data-no-card-nav]")
        )
          event.currentTarget.querySelector("a")?.click();
      }}
    >
      <div data-web-feed={web || undefined} data-app-feed={app || undefined} className={feed.card + " " + vertical.card}>
        <InternalLink
          href={"/archive/" + item.id}
          aria-label={[item.title, context].filter(Boolean).join(" · ")}
          className={feed.imageRegion + " " + vertical.media}
          onClick={(e) => {
            if (e.ctrlKey || e.shiftKey || e.altKey || e.metaKey || e.button)
              return;
            onOpen();
          }}
        >
          {url && failed !== url ? (
            <img
              className={feed.image}
              alt=""
              src={url}
              onError={() => setFailed(url)}
              loading="lazy"
              style={{ width: "100%", height: "100%", display: "block" }}
            />
          ) : (
            <div className={feed.imagePlaceholder}>
              <UiIcon name={item.categoryIcon} size={28} />
            </div>
          )}
          <div className={feed.imageMeta}>
            <span className={feed.categoryChip}>{app || web ? compactCategory(item.categoryLabel) : item.categoryLabel}</span>
            {app && (
              <span className={tile.imageHelp}><HelpMark state={item.statusKind === "help" ? "help" : null} /></span>
            )}
            {!web && !app && item.statusKind !== "normal" && item.statusKind !== "resolved" && (
              <span
                className={
                  item.statusKind === "help" ? feed.helpChip : app && item.statusKind === "ended" ? feed.endedChip : feed.categoryChip
                }
              >
                {item.statusLabel}
              </span>
            )}
          </div>
          <div className={feed.imageTitleArea}>
            <h2 className={feed.title}>
              {unread && <span className={tile.dot} />} {item.title}
            </h2>
          </div>
        </InternalLink>
        <div className={feed.textRegion + " " + vertical.copy}>
          <div className={feed.body}>
            <InlineRecordSummary
              text={item.latestNote}
              time={item.latestRecordTime}
              className={feed.summary}
            />
          </div>
        <div className="web-feed-stats" style={web ? undefined : app ? {display:"flex",alignItems:"center",gap:4,minWidth:0} : {display:"contents"}}>
          <ProjectMetaLine
            recordCount={item.recordCount}
            durationDays={item.durationDays}
            ended={item.statusKind === "ended" || (app && item.ended)}
            cardFollowerCount
            followerCount={app ? undefined : item.followerCount}
            order={["follow", "record", "duration"]}
            compactProjectStats
            style={{ flexWrap: "nowrap", gap: 8 }}
            className={feed.projectMeta}
          />
          {web && <HelpMark state={item.statusKind === "help" ? "help" : null} />}
          {app && (item.ended || item.statusKind === "ended") && <EndedMark />}
        </div>
          <div className={feed.ownerRow} style={{ paddingRight: app || web ? 0 : 40, gap: app ? 2 : undefined }}>
            <InternalLink
              className={feed.owner}
              href={"/user/" + item.ownerId}
              style={{ textDecoration: "none" }}
            >
              {item.ownerName}
              {item.ownerRegion && (app ? "·" : " · ") + item.ownerRegion}
            </InternalLink>
            {web && <span className={tile.webActions} data-no-card-nav="true">
              {(item.ended || item.statusKind === "ended") && <span>{endLabel}</span>}
              {actions}
            </span>}
            {app && actions && <span className={tile.inlineActions} data-no-card-nav="true">{actions}</span>}
          </div>
        </div>
      </div>
      {!app && !web && actions && <div className={tile.actions}>{actions}</div>}
    </article>
  );
}
