"use client";
import type { PendingCloudSyncProgress, PendingCloudSyncResult } from "@/lib/pending-cloud-sync";

export type UploadFeedback = {
  ownerId: string;
  archiveId: string;
  recordId?: string;
  phase: "uploading" | "success" | "failed";
  progress?: PendingCloudSyncProgress;
  cacheRefreshFailed?:boolean;
  receipt?: { records: number; projects: number };
};

export function uploadReceipt(feedback: UploadFeedback, results: PendingCloudSyncResult[]): UploadFeedback {
  const projects = new Set<string>();
  let records = 0;
  for (const result of results) {
    if (result.archiveUpdated && result.cloudArchiveId) projects.add(result.cloudArchiveId);
    records += result.confirmedRecords ?? (result.success ? result.recordCount : 0);
  }
  return {
    ...feedback, cacheRefreshFailed: results.some(row=>row.cacheRefreshFailed) && results.every(row=>row.success || row.cacheRefreshFailed),
    phase: results.every(result => result.success) ? "success" : "failed",
    receipt: { records, projects: projects.size },
  };
}

export function receiptText(receipt: UploadFeedback["receipt"], zh: boolean) {
  if (!receipt) return "";
  const {records, projects} = receipt;
  const parts = [
    records && (zh ? records+" 条记录" : records+" record"+(records===1?"":"s")),
    projects && (zh ? projects+" 个项目" : projects+" project"+(projects===1?"":"s")),
  ].filter(Boolean);
  return parts.length ? parts.join(zh?"、":", ") + (zh?"已上传成功":" uploaded successfully") : "";
}

type Props = {
  language:"zh"|"en"; label:string; pendingLabel:string; onUpload?:()=>void;
  busy?:boolean; feedback?:UploadFeedback; aggregate?:boolean;
};
export default function PendingUploadRail({language,label,pendingLabel,onUpload,busy,feedback,aggregate}:Props) {
  const zh = language === "zh";
  const progress = feedback?.progress;
  const total = progress && progress.total>0 ? progress.total : 1;
  const completed = progress ? Math.min(total,Math.max(0,progress.completed)) : 0;
  const batchSize = aggregate && progress?.batchTotal ? progress.batchTotal : 1;
  const batchOffset = batchSize > 1 ? (progress?.batchIndex || 1) - 1 : 0;
  const fraction = (batchOffset + completed / total) / batchSize;
  const percent = Math.floor(fraction * 100);
  const summary = receiptText(feedback?.receipt, zh);
  return <div data-pending-upload-rail="true" style={{minHeight:26,display:"flex",alignItems:"center",justifyContent:"center",padding:"2px 0",fontSize:12,fontWeight:400,color:"#40583d",width:"100%",flexWrap:"wrap"}}>
    {feedback?.phase === "failed" && <span role="alert" style={{color:"#95422e"}}>
      {summary && <>{summary}{zh?"，":". "}</>}{feedback.cacheRefreshFailed ? (zh?"本机缓存待更新":"Device cache needs refresh") : summary ? (zh?"其余内容待核对":"Check remaining items") : (zh?"上传未完成":"Upload incomplete")}
    </span>}
    {feedback?.phase === "success" ? <span role="status" style={{color:"#57834c"}}>
      {summary || (zh?"已上传":"Uploaded")}
    </span> : feedback?.phase === "uploading" ? <span role="status" style={{width:"100%",display:"grid",gap:3}}>
      <span>{percent < 100 ? (zh?"上传中 ":"Uploading ")+percent+"%" : zh?"核对中":"Verifying"}</span>
      <progress aria-label={zh?"正在上传":"Uploading"} max={batchSize * total} value={batchOffset * total + completed} style={{width:"100%",height:6,accentColor:"#64965b"}}/>
    </span>
      : onUpload && !feedback?.receipt ? <button type="button" data-no-card-nav="true" disabled={busy} onClick={event=>{event.stopPropagation();onUpload();}} style={{width:"100%",minHeight:24,border:"1px solid #dce5d8",borderRadius:6,background:"transparent",color:"#52754a",fontSize:12,fontWeight:400,padding:"3px 6px"}}>{label}</button>
      : <span>{pendingLabel}</span>}
  </div>;
}
