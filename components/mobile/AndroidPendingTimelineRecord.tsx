"use client";
import { useLayoutEffect, useState } from "react";
import ArchiveRecordCard from "@/components/archive-detail/ArchiveRecordCard";
import ArchiveLightbox from "@/components/archive-detail/ArchiveLightbox";
import AppConfirmDialog from "@/components/mobile/AppConfirmDialog";
import PendingUploadRail, { type UploadFeedback } from "@/components/mobile/PendingUploadRail";
import { LocalPhotoUrls } from "@/lib/local-photo-urls";
import { localRecordToRecordItem } from "@/lib/local-archive-detail-adapters";
import { canCancelPendingTimelineRecord } from "@/lib/android-pending-timeline";
import type { ArchiveDetailArchive, LightboxImage, RecordItem } from "@/lib/archive-detail-types";
import type { LocalRecordWithImages } from "@/lib/local-offline-db";
export default function AndroidPendingTimelineRecord({ archive, row, record, index, language, startTime, busy, feedback, onEdit, onUpload, onCancel }: {
  archive: ArchiveDetailArchive; row: RecordItem; record: LocalRecordWithImages; index: number; language: "zh"|"en"; startTime?: string|null; busy?: boolean; feedback?: UploadFeedback;
  onEdit?:()=>void; onUpload?:()=>void; onCancel?:()=>Promise<void>;
}) {
  const [urls,setUrls]=useState<Map<string,string>>(new Map());
  const [confirm,setConfirm]=useState(false);
  const [deleting,setDeleting]=useState(false);
  const [lightbox,setLightbox]=useState<{images:LightboxImage[];index:number;note:string}|null>(null);
  const zh=language==="zh";
  const [photos] = useState(() => new LocalPhotoUrls());
  useLayoutEffect(() => () => photos.releaseExcept(), [photos]);
  useLayoutEffect(()=>{
    const batch = photos.begin(archive.user_id || "", archive.id);
    const next = new Map<string,string>();
    for (const image of record.images) {
      const url = batch.read(image);
      if (url) next.set(image.id, url);
    }
    setUrls(next);
    batch.finish();
  },[photos, archive.id, archive.user_id, record]);
  const local=localRecordToRecordItem(record,record.images.map(image=>urls.get(image.id)||""));
  const receipts=new Set(record.images.filter(image=>urls.has(image.id)).map(image=>image.sync.cloud_media_id || image.sync.client_operation_id).filter(Boolean));
  const item={...row,media:[...(local.media||[]),...(row.media||[]).filter(media=>!receipts.has(media.id))]};
  const blocked=Boolean(busy||deleting);
  const cancelable=canCancelPendingTimelineRecord(record);
  return <>
    <ArchiveRecordCard archive={archive} item={item} index={index} mode="viewer" variant="local" showLocalStatus={false} isMobileViewport
      startTime={startTime||archive.created_at} isHighlighted={false} sameTagLinks={[]}
      onOpenLightbox={(media,i,current)=>{const images=media.map(m=>({id:m.id,recordId:m.record_id,url:m.display_url||m.url||"",alt:m.original_filename||""})).filter(m=>m.url);if(images.length)setLightbox({images,index:i,note:current.note||""});}}
      onDeleteMedia={async()=>{}} onVisibilityChange={async()=>{}} onSetHelpStatus={async()=>{}} onRemoveTag={()=>{}} onAddTag={async()=>{}}
      imageTransfer={feedback?.progress}
      pendingUploadSlot={<PendingUploadRail language={language} label={zh?"上传":"Upload"} pendingLabel={zh?"记录待上传":"Record pending upload"} busy={blocked} onUpload={onUpload} feedback={feedback}/>}
      pendingActions={[
        {label:zh?"编辑":"Edit",disabled:blocked||!onEdit||record.sync.status!=="pending-cloud-sync"||Boolean(record.sync.attempt_count),onClick:()=>onEdit?.()},
        {label:zh?"删除":"Delete",danger:true,disabled:blocked||!onCancel||!cancelable,onClick:()=>setConfirm(true)}
      ]}/>
    {lightbox&&<ArchiveLightbox images={lightbox.images} index={lightbox.index} isMobileViewport note={lightbox.note}
      onChange={index=>setLightbox(value=>value?{...value,index}:null)} onClose={()=>setLightbox(null)}/>}
    <AppConfirmDialog open={confirm&&cancelable&&!blocked&&Boolean(onCancel)} title={zh?"删除待上传记录":"Delete pending record"}
      message={zh?"确定删除这条从未上传的记录及其照片？删除后不能恢复。":"Delete this never-uploaded record and photos? This cannot be undone."}
      confirmLabel={zh?"删除":"Delete"} cancelLabel={zh?"取消":"Cancel"} destructive onCancel={()=>setConfirm(false)}
      onConfirm={()=>{setConfirm(false);if(!onCancel||!cancelable||blocked)return;setDeleting(true);void onCancel().finally(()=>setDeleting(false));}}/>
  </>;
}
