"use client";

import {useEffect,useRef,useState,type CSSProperties} from "react";
import {Capacitor} from "@capacitor/core";
import ConfirmDialog from "@/components/ConfirmDialog";
import {showToast} from "@/components/Toast";
import {saveViewedImage} from "@/lib/image-save";

export default function AlipayPaymentQrImage({src:url,actionLabel,alt,language,style}:{src:string;actionLabel:string;alt:string;language:"zh"|"en";style:CSSProperties}){
  const [open,setOpen]=useState(false);
  const [saving,setSaving]=useState(false);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const start=useRef<{x:number;y:number}|null>(null);
  const native=Capacitor.isNativePlatform();
  function cancelPress(){if(timer.current!==null)clearTimeout(timer.current);timer.current=null;start.current=null;}
  useEffect(()=>()=>{if(timer.current!==null)clearTimeout(timer.current)},[url]);
  async function saveQr(){
    if(saving)return;
    setSaving(true);
    try{
      if(await saveViewedImage(url,"alipay-payment-qr",{gallery:true})){
        setOpen(false);
        showToast(language==="zh"?"收款码已保存，请在支付宝扫一扫中选择相册识别。":"QR code saved. Open Alipay Scan and select the image.");
      }
    }catch{showToast(language==="zh"?"保存失败，请重试。":"Could not save the QR code. Try again.")}
    finally{setSaving(false)}
  }
  return <>
    <img src={url} title={actionLabel} alt={alt} draggable={false} style={{...style,userSelect:"auto",WebkitTouchCallout:"default"} as CSSProperties}
      onContextMenu={event=>{if(native){event.preventDefault();cancelPress();setOpen(true)}}}
      onPointerDown={event=>{if(!native||event.button!==0)return;cancelPress();start.current={x:event.clientX,y:event.clientY};timer.current=setTimeout(()=>{cancelPress();setOpen(true)},550)}}
      onPointerMove={event=>{if(start.current&&Math.hypot(event.clientX-start.current.x,event.clientY-start.current.y)>12)cancelPress()}}
      onPointerUp={cancelPress} onPointerCancel={cancelPress} onPointerLeave={cancelPress}/>
    <button type="button" onClick={()=>setOpen(true)} style={{border:0,background:"transparent",color:"#416c3a",fontSize:13,padding:"4px 0",cursor:"pointer",textDecoration:"underline"}}>
      {language==="zh"?(native?"长按或保存收款码":"保存收款码"):"Save QR code"}
    </button>
    <ConfirmDialog open={open} title={language==="zh"?"保存支付宝收款码":"Save Alipay QR code"}
      message={language==="zh"?"保存图片后，打开支付宝扫一扫，选择相册中的收款码识别。":"Save the image, then open Alipay Scan and select the QR code from your photos."}
      confirmText={language==="zh"?(saving?"正在保存…":"保存图片"):(saving?"Saving…":"Save image")}
      confirmDisabled={saving} cancelDisabled={saving} onConfirm={saveQr} onClose={()=>setOpen(false)}/>
  </>;
}
