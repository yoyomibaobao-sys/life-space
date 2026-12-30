import type { ReactNode } from "react";
import InlineRecordSummary from "@/components/ui/InlineRecordSummary";
import ProjectMetaLine from "@/components/ui/ProjectMetaLine";
import feed from "@/components/discover/DiscoverProjectFeed.module.css";
import vertical from "@/components/ui/VerticalFeedCard.module.css";

export default function FeedProjectContent({note,time,records,days,ended,followers,app,web,status,children}:{
  note?:string|null; time?:string|null; records:number; days?:number|null; ended?:boolean; followers:number;
  app:boolean; web:boolean; status:ReactNode; children:ReactNode;
}) {
  return <div className={feed.textRegion + " " + vertical.copy}>
    <div className={feed.body}>
      <InlineRecordSummary text={note} time={time} className={feed.summary}/>
    </div>
    <div className="web-feed-stats" style={web ? undefined : app ? {display:"flex",alignItems:"center",gap:4,minWidth:0} : {display:"contents"}}>
      <ProjectMetaLine recordCount={records} durationDays={days} ended={ended} cardFollowerCount
        followerCount={followers} order={["follow","record","duration"]} compactProjectStats
        style={{flexWrap:"nowrap",gap:app ? 10 : 8}} className={feed.projectMeta}/>
      {status}
    </div>
    {children}
  </div>;
}
