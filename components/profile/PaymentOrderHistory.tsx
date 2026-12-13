"use client";
import {useEffect,useRef,useState,type CSSProperties} from "react";
import {supabase} from "@/lib/supabase";
import Link from "@/components/navigation/InternalLink";
import ConfirmDialog from "@/components/ConfirmDialog";
import {showToast} from "@/components/Toast";
import {useLanguage} from "@/lib/i18n/useLanguage";
import {formatMembershipDate,getMembershipPlanLabel} from "@/lib/membership";
export type MembershipPaymentRow = {
  id: string;
  order_number: string | null;
  plan: string | null;
  status: string | null;
  amount: number | string | null;
  currency: string | null;
  payment_method: string | null;
  payment_reference: string | null;
  note: string | null;
  paid_at: string | null;
  submitted_at: string | null;
  service_started_at: string | null;
  service_ends_at: string | null;
  review_note: string | null;
  created_at: string | null;
  expires_at: string | null;
  payment_destination_label: string | null;
  payment_destination_version: string | null;
  close_reason: string | null;
};

function formatPaymentAmount(amount?: number | string | null, currency?: string | null) {
  const value = Number(amount || 0);
  if (!Number.isFinite(value)) return `${currency || ""} ${amount || ""}`.trim();
  if (currency === "CNY") return `¥${value.toFixed(2)}`;
  if (currency === "USD") return `US$${value.toFixed(2)}`;
  return `${value.toFixed(2)} ${currency || ""}`.trim();
}

function getPaymentMethodLabel(method: string | null | undefined, language: "zh" | "en") {
  if (method === "wechat") return language === "en" ? "WeChat Pay" : "微信";
  if (method === "alipay") return language === "en" ? "Alipay" : "支付宝";
  if (method === "paypal") return "PayPal";
  if (method === "manual") return language === "en" ? "Manual confirmation" : "人工确认";
  if (method === "other") return language === "en" ? "Other" : "其他";
  return method || (language === "en" ? "Not recorded" : "未记录");
}

function getProfilePaymentStatusLabel(status: string | null | undefined, language: "zh" | "en") {
  if (status === "pending_payment") return language === "en" ? "Payment pending" : "待付款";
  if (status === "submitted") return language === "en" ? "Confirmation pending" : "待管理员确认";
  if (status === "needs_update") return language === "en" ? "More proof needed" : "需补充凭证";
  if (status === "confirmed") return language === "en" ? "Confirmed" : "已确认";
  if (status === "refunded") return language === "en" ? "Refunded" : "已退款";
  if (status === "canceled") return language === "en" ? "Canceled" : "已取消";
  if (status === "expired") return language === "en" ? "Expired" : "已失效";
  return language === "en" ? "Not recorded" : "未记录";
}

export default function PaymentOrderHistory({rows,ownerId}:{rows:MembershipPaymentRow[];ownerId:string}){
  const {language,t}=useLanguage();
  const [hidden,setHidden]=useState<{ownerId:string;ids:string[]}>({ownerId:"",ids:[]});
  const [target,setTarget]=useState<{ownerId:string;id:string}|null>(null);
  const [deleting,setDeleting]=useState(false);
  const ownerRef=useRef(ownerId);
  ownerRef.current=ownerId;
  useEffect(()=>{setHidden({ownerId,ids:[]});setTarget(null);setDeleting(false)},[ownerId]);
  const visibleRows=rows.filter(row=>row.status!=="canceled"||hidden.ownerId!==ownerId||!hidden.ids.includes(row.id));
  const validTarget=!!target&&!!ownerId&&target.ownerId===ownerId&&rows.some(row=>row.id===target.id&&row.status==="canceled");
  async function hideOrder(){
    if(!target||!validTarget||deleting)return;
    const current=target;
    setDeleting(true);
    try{
      const auth=await supabase.auth.getUser();
      if(auth.error||auth.data.user?.id!==current.ownerId||ownerRef.current!==current.ownerId)throw new Error("not_authenticated");
      const {error}=await supabase.from("membership_payment_hidden").insert({order_id:current.id,user_id:current.ownerId});
      if(error){
        if(error.code!=="23505")throw error;
        const check=await supabase.from("membership_payment_hidden").select("order_id").eq("user_id",current.ownerId).eq("order_id",current.id).maybeSingle();
        if(check.error||!check.data)throw error;
      }
      if(ownerRef.current!==current.ownerId)return;
      setHidden(prev=>({ownerId:current.ownerId,ids:[...new Set([...(prev.ownerId===current.ownerId?prev.ids:[]),current.id])]}));
      setTarget(null);
      showToast(language==="zh"?"订单已删除":"Order removed");
    }catch{if(ownerRef.current===current.ownerId)showToast(language==="zh"?"删除未成功，请联网后重试。":"Could not remove the order. Connect and try again.")}
    finally{if(ownerRef.current===current.ownerId)setDeleting(false)}
  }
  return <><div style={{display:"grid",gap:10}}>
          {visibleRows.length === 0 ? (
            <div style={emptyPaymentStyle}>{t.profile.no_payment_orders}</div>
          ) : (
            visibleRows.map((payment) => (
              <div key={payment.id} style={paymentCardStyle}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                  <div>
                    <div style={{ fontSize: 16, fontWeight: 700, color: "#243123" }}>
                      {formatPaymentAmount(payment.amount, payment.currency)}
                    </div>
                    <div style={{ marginTop: 5, fontSize: 13, color: "#6f7b69" }}>
                      {getMembershipPlanLabel(payment.plan, language)} · {getPaymentMethodLabel(payment.payment_method, language)}
                    </div>
                  </div>
                  <span style={profilePaymentStatusStyle(payment.status)}>
                    {getProfilePaymentStatusLabel(payment.status, language)}
                  </span>
                </div>

                {payment.order_number ? (
                  <div style={paymentMetaTextStyle}>{t.profile.order_number}{payment.order_number}</div>
                ) : null}
                {payment.payment_destination_label ? (
                  <div style={paymentMetaTextStyle}>
                    {t.profile.order_payment_destination}{payment.payment_destination_label}
                  </div>
                ) : null}
                <div style={paymentMetaTextStyle}>
                  {payment.status === "confirmed" ? t.profile.payment_time : t.profile.order_time}
                  {formatMembershipDate(payment.paid_at || payment.submitted_at || payment.created_at, language)}
                </div>
                {payment.status === "pending_payment" && payment.expires_at ? (
                  <div style={paymentMetaTextStyle}>
                    {t.profile.order_expires_at}{formatMembershipDate(payment.expires_at, language)}
                  </div>
                ) : null}
                {payment.status === "confirmed" ? (
                  <div style={paymentMetaTextStyle}>
                    {t.profile.service_period}{formatMembershipDate(payment.service_started_at, language)} - {formatMembershipDate(payment.service_ends_at, language)}
                  </div>
                ) : null}
                {payment.payment_reference ? (
                  <div style={paymentMetaTextStyle}>
                    {t.profile.transaction_reference}{payment.payment_reference}
                  </div>
                ) : null}
                {payment.status === "needs_update" && payment.review_note ? (
                  <div style={paymentReviewNoteStyle}>{payment.review_note}</div>
                ) : null}
                {payment.note ? (
                  <div style={paymentMetaTextStyle}>
                    {t.profile.note}{payment.note}
                  </div>
                ) : null}
                {payment.status === "needs_update" ? (
                  <Link href="/membership/payment" style={paymentUpdateLinkStyle}>{t.profile.update_payment_proof}</Link>
                ) : null}
                {payment.status === "canceled" && ownerId && <div style={{display:"flex",justifyContent:"flex-end",marginTop:8}}><button type="button" disabled={deleting} onClick={() => setTarget({ownerId,id:payment.id})} style={{border:"1px solid #e5d3cd",background:"#fff",borderRadius:8,padding:"5px 10px",color:"#985245",cursor:"pointer"}}>{language === "zh" ? "删除" : "Delete"}</button></div>}
              </div>
            ))
          )}</div><ConfirmDialog open={validTarget} title={language==="zh"?"删除已取消订单":"Delete canceled order"} message={language==="zh"?"从账号订单列表删除该订单？网页端与 APP 同步，后台仍保留原始记录。":"Remove this order from your account history on all devices? The original order remains in the system."} confirmText={language==="zh"?"删除":"Delete"} danger confirmDisabled={deleting} cancelDisabled={deleting} onConfirm={hideOrder} onClose={()=>setTarget(null)}/></>
}
const paymentHistorySectionStyle: CSSProperties = {
  marginTop: 14,
  background: "#fffdf7",
  border: "1px solid #eadfca",
  borderRadius: 18,
  padding: 14,
};

const paymentHeadingStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 12,
};

const paymentRefreshButtonStyle: CSSProperties = {
  width: 36,
  height: 36,
  flex: "0 0 36px",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  border: "1px solid #d9e3d4",
  borderRadius: 999,
  background: "#ffffff",
  color: "#4d6949",
};

const paymentCardStyle: CSSProperties = {
  background: "#fffaf0",
  border: "1px solid #eadfca",
  borderRadius: 14,
  padding: "12px 13px",
};

const paymentMetaTextStyle: CSSProperties = {
  marginTop: 5,
  color: "#6f7b69",
  fontSize: 13,
  lineHeight: 1.55,
  overflowWrap: "anywhere",
};

function profilePaymentStatusStyle(status: string | null | undefined): CSSProperties {
  const needsUpdate = status === "needs_update";
  const submitted = status === "submitted";
  return {
    alignSelf: "flex-start",
    padding: "4px 8px",
    borderRadius: 999,
    color: needsUpdate ? "#994625" : submitted ? "#786018" : "#3d6c3b",
    background: needsUpdate ? "#fff0e7" : submitted ? "#fff6d9" : "#eaf4e6",
    fontSize: 12,
    fontWeight: 800,
  };
}

const paymentReviewNoteStyle: CSSProperties = {
  marginTop: 8,
  padding: "8px 9px",
  borderRadius: 10,
  background: "#fff0e7",
  color: "#914628",
  fontSize: 13,
  lineHeight: 1.5,
};

const paymentUpdateLinkStyle: CSSProperties = {
  display: "inline-flex",
  marginTop: 8,
  color: "#3f703d",
  fontSize: 13,
  fontWeight: 800,
  textDecoration: "none",
};

const emptyPaymentStyle: CSSProperties = {padding:12,color:"#6f7b69",fontSize:14};
