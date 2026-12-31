"use client";
import type { PendingCloudSyncProgress } from "@/lib/pending-cloud-sync";
export type UploadFeedback = { ownerId: string; archiveId: string; recordId?: string; phase: "uploading" | "success" | "failed"; progress?: PendingCloudSyncProgress };
export default function PendingUploadRail({language,label,pendingLabel,onUpload,busy,feedback}: {language:"zh"|"en";label:string;pendingLabel:string;onUpload?:()=>void;busy?:boolean;feedback?:UploadFeedback}) {
  const zh=language==="zh";
  const progress=feedback?.progress;
  const total=progress && progress.total>0 ? progress.total : 1;
  const completed=progress ? Math.min(total,Math.max(0,progress.completed)) : 0;
  return <div data-pending-upload-rail="true" style={{minHeight:26,display:"flex",alignItems:"center",justifyContent:"center",padding:"2px 0",fontSize:12,fontWeight:400,color:"#657461"}}>
    {feedback?.phase==="failed" && <span role="alert" style={{flexShrink:0,marginRight:8}}>{zh?"上传未完成":"Upload incomplete"}</span>}
    {feedback?.phase==="success" ? <span role="status" style={{color:"#57834c"}}>{zh?"已上传":"Uploaded"}</span>
      : feedback?.phase==="uploading" ? <progress aria-label={zh?"正在上传":"Uploading"} max={total} value={completed} style={{width:"100%",height:6,accentColor:"#64965b"}}/>
      : onUpload ? <button type="button" data-no-card-nav="true" disabled={busy} onClick={event=>{event.stopPropagation();onUpload();}} style={{width:"100%",minHeight:24,border:"1px solid #dce5d8",borderRadius:6,background:"transparent",color:"#52754a",fontSize:12,fontWeight:400,padding:"3px 6px"}}>{label}</button>
      : <span>{pendingLabel}</span>}
  </div>;
}
