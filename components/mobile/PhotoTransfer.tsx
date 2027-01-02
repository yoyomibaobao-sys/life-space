"use client";
import UiIcon from "@/components/ui/UiIcon";
import { useEffect, useRef, useState } from "react";

function Photo({file, fraction, remove, zh}: {file:File;fraction?:number;remove?:()=>void;zh:boolean}) {
  const [url,setUrl] = useState("");
  useEffect(() => {
    const src = URL.createObjectURL(file);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  },[file]);
  const percent = Math.floor((fraction ?? 0)*100);
  return <div style={{position:"relative",minWidth:0}}>
    {url && <img src={url} alt="" style={{display:"block",width:"100%",aspectRatio:"1",objectFit:"cover",borderRadius:10}} />}
    {remove && <button type="button" aria-label={zh?"移除照片":"Remove photo"} onClick={remove}
      style={{position:"absolute",top:2,right:2,width:30,height:30,borderRadius:16,color:"white",background:"#213625ce",border:0}}><UiIcon name="close" size={16}/></button>}
    {fraction !== undefined && <div style={{position:"absolute",bottom:0,left:0,right:0,background:"#19351ccc",color:"white",borderRadius:"0 0 10px 10px",padding:"4px 6px",fontSize:12}}>
      {percent === 100 ? (zh?"已传输":"Sent") : (zh?"上传中 ":"Uploading ")+percent+"%"}
      <progress aria-label={file.name} value={percent} max={100} style={{display:"block",width:"100%",height:6,accentColor:"#9cce87"}}/>
    </div>}
  </div>;
}

export default function PhotoTransfer({files,progress,remove,zh,note}: {
  files: File[]; progress?:number[];remove?:(index:number)=>void;zh:boolean;note?:string;
}) {
  const ref=useRef<HTMLDivElement>(null);
  const uploading=!!progress;
  useEffect(()=>{if(uploading) ref.current?.scrollIntoView?.({block:"nearest"});},[uploading]);
  return <div ref={ref} style={{background:"#fff",padding:8,borderRadius:14,marginBlock:6}}>
    <div style={{display:"grid",gridTemplateColumns:remove?"repeat(4,minmax(0,1fr))":"repeat(2,minmax(0,1fr))",gap:6}}>
      {files.map((file,i)=><Photo key={i+":"+file.name} file={file} fraction={progress && (progress[i] ?? 0)} remove={remove ? ()=>remove(i) : undefined} zh={zh}/>)}
    </div>
    {note && <div style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{note}</div>}
    {progress && <small role="status" style={{color:"#40583d"}}>{files.every((_,i)=>progress[i]===1) ? (zh?"保存中…":"Saving…") : (zh?"上传中":"Uploading")}</small>}
  </div>;
}
