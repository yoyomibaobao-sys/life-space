"use client";

import Link from "@/components/navigation/InternalLink";
import { AppCardContext } from "@/components/ui/AppCardContext";
import { useContext, useEffect, useState, type CSSProperties, type ChangeEvent } from "react";
import UiIcon from "@/components/ui/UiIcon";
import AlipayPaymentQrImage from "@/components/membership/AlipayPaymentQrImage";
import { showToast } from "@/components/Toast";
import ConfirmDialog from "@/components/ConfirmDialog";
import { buildLoginHref } from "@/lib/auth-return";
import { getPayPalPaymentCopy } from "@/lib/i18n/paypal-payment";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { normalizeMembershipRpcResult, hasActivePlus } from "@/lib/membership";
import { PAYPAL_MEMBERSHIP_AMOUNT } from "@/lib/paypal-order";
import { supabase } from "@/lib/supabase";
import { resolveRuntimeCloudUrl } from "@/lib/runtime-cloud-origin";
import { requestAndroidRemoteApi } from "@/lib/android-remote-api";
import { Browser } from "@capacitor/browser";
import { Capacitor } from "@capacitor/core";

type PaymentOption = "alipay" | "paypal";
type PaymentOrderStatus =
  | "pending_payment"
  | "submitted"
  | "needs_update"
  | "confirmed"
  | "refunded"
  | "canceled"
  | "expired";

type PaymentOrder = {
  id: string;
  order_number: string;
  status: PaymentOrderStatus;
  amount: number | string;
  currency: "CNY" | "USD";
  payment_method: PaymentOption;
  payment_reference: string | null;
  proof_path: string | null;
  submitted_at: string | null;
  review_note: string | null;
  created_at: string | null;
  expires_at: string | null;
  payment_destination_key: string | null;
  payment_destination_label: string | null;
  payment_destination_url: string | null;
  payment_destination_version: string | null;
};

type PaymentOrderRpcResult = Partial<PaymentOrder> & {
  ok?: boolean;
  found?: boolean;
  error_message?: string | null;
};

type PayPalCheckoutResult = {
  ok?: boolean;
  approveUrl?: string;
  redirectUrl?: string;
  error?: string;
};

type PayPalStatusResult = {
  enabled?: boolean;
};

const DEFAULT_ALIPAY_PAYMENT_QR_URL =
  "/payments/alipay-cloud-membership-64.jpg";
const DEFAULT_ALIPAY_PAYEE_NAME = "有时空间";
const configuredAlipayQrUrl =
  process.env.NEXT_PUBLIC_ALIPAY_PAYMENT_QR_URL?.trim() ||
  DEFAULT_ALIPAY_PAYMENT_QR_URL;
const ALIPAY_PAYMENT_QR_URL =
  configuredAlipayQrUrl.startsWith("/") ||
  configuredAlipayQrUrl.startsWith("https://")
    ? configuredAlipayQrUrl
    : "";
const ALIPAY_PAYEE_NAME =
  process.env.NEXT_PUBLIC_ALIPAY_PAYEE_NAME?.trim() ||
  DEFAULT_ALIPAY_PAYEE_NAME;
const ALIPAY_PAYMENT_READY = Boolean(
  ALIPAY_PAYMENT_QR_URL && ALIPAY_PAYEE_NAME
);
function normalizeOrder(value: unknown): PaymentOrder | null {
  const candidate = Array.isArray(value) ? value[0] : value;
  if (!candidate || typeof candidate !== "object") return null;
  const row = candidate as PaymentOrderRpcResult;
  if (!row.id || !row.order_number || !row.status || !row.currency || !row.payment_method) {
    return null;
  }
  return row as PaymentOrder;
}

function formatAmount(order: Pick<PaymentOrder, "amount" | "currency">) {
  const amount = Number(order.amount || 0);
  return order.currency === "CNY" ? `¥${amount.toFixed(2)}` : `US$${amount.toFixed(2)}`;
}

function safePaymentDestinationUrl(value: string | null | undefined, fallback: string) {
  const candidate = value?.trim() || fallback;
  return candidate.startsWith("/") || candidate.startsWith("https://")
    ? candidate
    : fallback;
}

export default function MembershipPaymentPage() {
  const { language, t } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState<PaymentOption | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const [paypalStarting, setPaypalStarting] = useState(false);
  const [paypalPaymentReady, setPaypalPaymentReady] = useState(false);
  const [userId, setUserId] = useState("");
  const [term, setTerm] = useState<{start: Date; end: Date; renewal: boolean} | null>(null);
  const [copied, setCopied] = useState(false);
  const [example, setExample] = useState(false);
  const [userEmail, setUserEmail] = useState("");
  const [order, setOrder] = useState<PaymentOrder | null>(null);
  const [cancelTarget, setCancelTarget] = useState<{ orderId: string; ownerId: string } | null>(null);
  const cancelCurrent = Boolean(cancelTarget && userId && cancelTarget.ownerId === userId &&
    order?.id === cancelTarget.orderId && order.status === "pending_payment" &&
    !loading && !creating && !submitting && !paypalStarting);
  useEffect(() => { setCancelTarget(null); }, [userId, order?.id, order?.status]);
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const app = useContext(AppCardContext) || Capacitor.isNativePlatform();
  const zh = language === "zh";
  const paypalCopy = getPayPalPaymentCopy(language);

  useEffect(() => {
    let active = true;

    async function loadPayPalStatus() {
      try {
        if (Capacitor.isNativePlatform()) {
          const response = await requestAndroidRemoteApi<PayPalStatusResult>("/api/paypal/status");
          if (active) setPaypalPaymentReady(response.ok && response.data?.enabled === true);
          return;
        }
        const response = await fetch(resolveRuntimeCloudUrl("/api/paypal/status"), { cache: "no-store" });
        const result = (await response.json().catch(() => null)) as
          | PayPalStatusResult
          | null;
        if (active) {
          setPaypalPaymentReady(Boolean(response.ok && result?.enabled));
        }
      } catch (error) {
        console.error("load PayPal status error:", error);
        if (active) setPaypalPaymentReady(false);
      }
    }

    void loadPayPalStatus();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;

    async function loadUserAndOrder() {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!active) return;
      setUserId(user?.id || "");
      setUserEmail(user?.email || "");

      if (!user) {
        setLoading(false);
        return;
      }

      const [{data, error}, membershipResult] = await Promise.all([
        supabase.rpc("get_my_open_membership_payment_order_json"),
        supabase.rpc("get_my_membership"),
      ]);
      if (!active) return;
      const membership = normalizeMembershipRpcResult(membershipResult.data);
      if (membershipResult.error) {
        console.error("load membership payment term error:", membershipResult.error);
        setTerm(null);
      } else {
        // A successful empty result has no active paid term, so show the Free estimate.
        // Keep an RPC error unavailable rather than mislabeling an unknown Plus account.
        const renewal = Boolean(membership && hasActivePlus(membership));
        const start = renewal ? new Date(membership!.paid_until!) : new Date();
        const end = new Date(start);
        end.setFullYear(end.getFullYear() + 1);
        if (end.getMonth() !== start.getMonth()) end.setDate(0);
        setTerm({start, end, renewal});
      }
      if (error) {
        console.error("load membership payment order error:", error);
        setErrorMessage(t.membership_page.order_load_failed);
      } else {
        const result = (Array.isArray(data) ? data[0] : data) as PaymentOrderRpcResult | null;
        const nextOrder = result?.ok && result.found !== false ? normalizeOrder(result) : null;
        setOrder(nextOrder);
      }
      setLoading(false);
    }

    void loadUserAndOrder();
    return () => {
      active = false;
    };
  }, [t.membership_page.order_load_failed]);

  async function createOrder(option: PaymentOption) {
    if (
      creating ||
      !userId ||
      (option === "alipay" && !ALIPAY_PAYMENT_READY) ||
      (option === "paypal" && !paypalPaymentReady)
    ) {
      if (option === "alipay" && !ALIPAY_PAYMENT_READY) {
        showToast(t.membership_page.alipay_not_configured);
      }
      return;
    }
    const copiedEmail = option === "alipay" ? copyPaymentEmail(false) : Promise.resolve(false);
    setCreating(option);
    setErrorMessage("");

    const { data, error } = await supabase.rpc("create_membership_payment_order_json", {
      p_currency: option === "alipay" ? "CNY" : "USD",
      p_payment_method: option,
    });

    setCreating(null);
    if (error) {
      console.error("create membership payment order error:", error);
      setErrorMessage(t.membership_page.order_create_failed);
      showToast(t.membership_page.order_create_failed);
      return;
    }

    const result = (Array.isArray(data) ? data[0] : data) as PaymentOrderRpcResult | null;
    const nextOrder = normalizeOrder(result);
    if (!result?.ok || !nextOrder) {
      const message = result?.error_message === "refund_request_open"
        ? (language === "zh" ? "此账号有一笔退款仍在处理中，处理结束后可创建新订单。" : "A refund is pending on this account. You can create an order after it is resolved.")
        : t.membership_page.order_create_failed;
      setErrorMessage(message);
      showToast(message);
      return;
    }

    setOrder(nextOrder);
    if (nextOrder.payment_method === "alipay" && await copiedEmail) setCopied(true);
    else showToast(t.membership_page.order_created);
    if (option === "paypal") await startPayPalCheckout(nextOrder);
  }

  async function startPayPalCheckout(orderToPay = order) {
    const order = orderToPay;
    if (
      !order ||
      order.payment_method !== "paypal" ||
      order.status !== "pending_payment" ||
      paypalStarting ||
      !paypalPaymentReady
    ) {
      return;
    }

    setPaypalStarting(true);
    setErrorMessage("");

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (session?.access_token) {
        headers.Authorization = `Bearer ${session.access_token}`;
      }

      const native = Capacitor.isNativePlatform();
      const response = native
        ? await requestAndroidRemoteApi<PayPalCheckoutResult>("/api/paypal/checkout", { method: "POST", json: { paymentId: order.id }, token: session?.access_token || null })
        : await (async () => {
          const response = await fetch(resolveRuntimeCloudUrl("/api/paypal/checkout"), {
            method: "POST", headers, body: JSON.stringify({ paymentId: order.id }),
          });
          return { ok: response.ok, data: (await response.json().catch(() => null)) as PayPalCheckoutResult | null };
        })();
      const result = response.data;

      if (!response.ok || !result?.ok) {
        console.error("start PayPal checkout failed:", result);
        setErrorMessage(paypalCopy.checkout_failed);
        showToast(paypalCopy.checkout_failed);
        return;
      }

      const destination = result.redirectUrl || result.approveUrl;
      if (!destination) {
        setErrorMessage(paypalCopy.checkout_failed);
        showToast(paypalCopy.checkout_failed);
        return;
      }

      if (native) {
        const url = new URL(resolveRuntimeCloudUrl(destination));
        const expectedSuccessUrl = new URL(resolveRuntimeCloudUrl("/membership/payment/success"));
        const isSuccess = Boolean(result.redirectUrl) && url.href === expectedSuccessUrl.href;
        const isApproval = !result.redirectUrl && url.protocol === "https:" && ["www.paypal.com", "paypal.com"].includes(url.hostname) && !url.username && !url.password && !url.port;
        if (!isSuccess && !isApproval) throw new Error("invalid_paypal_destination");
        await Browser.open({ url: url.href });
      } else {
        window.location.assign(destination);
      }
    } catch (error) {
      console.error("start PayPal checkout error:", error);
      setErrorMessage(paypalCopy.checkout_failed);
      showToast(paypalCopy.checkout_failed);
    } finally {
      setPaypalStarting(false);
    }
  }

  async function copyPaymentEmail(notify = true) {
    if (!userEmail) return;
    try {
      await navigator.clipboard.writeText(userEmail);
      if (notify) showToast(t.membership_page.payment_email_copied);
      return true;
    } catch {
      showToast(t.membership_page.copy_failed);
      return false;
    }
  }

  async function cancelPendingOrder() {
    if (!order || !cancelTarget || !cancelCurrent || canceling) return;
    const target = cancelTarget;

    setCanceling(true);
    setErrorMessage("");
    const identity = await supabase.auth.getUser();
    if (identity.error || identity.data.user?.id !== target.ownerId) {
      setCanceling(false);
      setCancelTarget(null);
      showToast(t.membership_page.cancel_order_failed);
      return;
    }
    const { data, error } = await supabase.rpc(
      "cancel_membership_payment_order_json",
      { p_order_id: target.orderId }
    );
    setCancelTarget(null);
    setCanceling(false);

    const result = (Array.isArray(data) ? data[0] : data) as PaymentOrderRpcResult | null;
    if (error || !result?.ok) {
      console.error("cancel membership payment order error:", error || result);
      setErrorMessage(t.membership_page.cancel_order_failed);
      showToast(t.membership_page.cancel_order_failed);
      return;
    }

    setOrder(null);
    setProofFile(null);
    showToast(t.membership_page.order_canceled);
  }

  function selectProof(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] || null;
    if (!file) {
      setProofFile(null);
      return;
    }

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setProofFile(null);
      setErrorMessage(t.membership_page.proof_image_required);
      showToast(t.membership_page.proof_image_required);
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setProofFile(null);
      setErrorMessage(t.membership_page.proof_size_limit);
      showToast(t.membership_page.proof_size_limit);
      return;
    }

    setErrorMessage("");
    setProofFile(file);
  }

  async function submitProof() {
    if (!order || !userId || !proofFile || submitting || order.payment_method !== "alipay") {
      if (!proofFile) showToast(t.membership_page.proof_required);
      return;
    }

    setSubmitting(true);
    setErrorMessage("");
    const proofPath = `${userId}/${order.id}/proof`;
    const { error: uploadError } = await supabase.storage
      .from("payment-proofs")
      .upload(proofPath, proofFile, { cacheControl: "0", contentType: proofFile.type, upsert: true });

    if (uploadError) {
      console.error("upload payment proof error:", uploadError);
      setSubmitting(false);
      setErrorMessage(t.membership_page.proof_upload_failed);
      showToast(t.membership_page.proof_upload_failed);
      return;
    }

    const { data, error } = await supabase.rpc("submit_membership_payment_order_json", {
      p_order_id: order.id,
      p_proof_path: proofPath,
      p_payment_reference: null,
    });

    setSubmitting(false);
    if (error) {
      console.error("submit membership payment order error:", error);
      setErrorMessage(t.membership_page.order_submit_failed);
      showToast(t.membership_page.order_submit_failed);
      return;
    }

    const result = (Array.isArray(data) ? data[0] : data) as PaymentOrderRpcResult | null;
    const nextOrder = normalizeOrder(result);
    if (!result?.ok || !nextOrder) {
      const expired = result?.error_message === "order_expired";
      const message = expired
        ? t.membership_page.order_expired
        : t.membership_page.order_submit_failed;
      if (expired) {
        setOrder(null);
        setProofFile(null);
      }
      setErrorMessage(message);
      showToast(message);
      return;
    }

    setOrder(nextOrder);
    setProofFile(null);
    showToast(t.membership_page.order_submitted);
  }

  const alipayPrice = order?.payment_method === "alipay" ? formatAmount(order) : t.membership_page.domestic_price.split("/")[0].trim();
  const paypalPrice = order?.payment_method === "paypal" ? formatAmount(order) : "US$" + PAYPAL_MEMBERSHIP_AMOUNT;
  const orderStatusLabel = order
    ? order.status === "submitted"
      ? t.membership_page.order_status_submitted
      : order.status === "needs_update"
        ? t.membership_page.order_status_needs_update
        : t.membership_page.order_status_pending
    : "";
  const orderDestinationUrl = order?.payment_method === "alipay"
    ? resolveRuntimeCloudUrl(safePaymentDestinationUrl(order.payment_destination_url, ALIPAY_PAYMENT_QR_URL))
    : "";
  const orderDestinationLabel = order?.payment_destination_label
    || (order?.payment_method === "alipay" ? ALIPAY_PAYEE_NAME : "LifeSpace");
  const orderDestinationReady = Boolean(
    order?.payment_method === "alipay" && orderDestinationUrl && orderDestinationLabel
  );
  const expiryText = order?.expires_at
    ? new Intl.DateTimeFormat(language === "en" ? "en" : "zh-CN", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(order.expires_at))
    : "";

  return (
    <main style={app ? { ...pageStyle, boxSizing: "border-box", padding: "8px 10px 32px" } : pageStyle}>
      <div className="mobile-app-desktop-only" style={backRowStyle}>
        <Link href="/profile" style={backLinkStyle}>
          <UiIcon name="arrow-left" size={16} />
          {t.membership_page.back_to_profile}
        </Link>
      </div>

      <header style={app ? {marginBottom: 8} : heroStyle}>
        <div className="mobile-app-desktop-only" style={eyebrowStyle}>{t.membership_page.payment_label}</div>
        <h1 className="mobile-app-desktop-only" style={titleStyle}>{t.membership_page.payment_page_title}</h1>
        <p style={subtitleStyle}>{app
          ? (zh ? "PayPal 付款后自动开通，支付宝提交凭证后由管理员核对开通。" : "PayPal activates automatically after payment. Alipay requires proof and admin approval.")
          : paypalCopy.payment_intro}</p>
      </header>

      {errorMessage ? <div style={errorStyle}>{errorMessage}</div> : null}

      {loading ? (
        <section style={cardStyle}>{t.membership_page.reading_status}</section>
      ) : !userEmail ? (
        <section style={cardStyle}>
          <h2 style={cardTitleStyle}>{t.membership_page.login_before_payment}</h2>
          <Link href={buildLoginHref("/membership/payment")} style={primaryButtonStyle}>
            {t.membership_page.login_and_continue_payment}
          </Link>
        </section>
      ) : (
        <>
          <section style={app ? appSectionStyle : {...cardStyle,gap:6}}>
            <div style={{display:"flex",alignItems:"center",gap:6,flexWrap:"wrap"}}>
              <span>{language === "zh" ? "当前登录账号" : "Signed in as"}</span>
              <strong style={emailStyle}>{userEmail}</strong>
              {!app && <button type="button" style={copyButtonStyle} onClick={() => void copyPaymentEmail()}>{language === "zh" ? "复制" : "Copy"}</button>}
            </div>
            {term ? <>
              <div>{term.renewal ? (language === "zh" ? "续费起始时间" : "Renewal start date") : (language === "zh" ? "预计开通时间" : "Estimated activation date")} · {term.start.toLocaleDateString(language === "zh" ? "zh-CN" : "en-GB")}</div>
              <div>{term.renewal ? (language === "zh" ? "续费到期时间" : "Renewal expiry date") : (language === "zh" ? "预计到期时间" : "Estimated expiry date")} · {term.end.toLocaleDateString(language === "zh" ? "zh-CN" : "en-GB")}</div>
            </> : <div>{language === "zh" ? "暂未取得会员期限" : "Membership dates unavailable"}</div>}
          </section>

          {!order ? (
            <section style={paymentGridStyle}>
              <article style={paymentCardStyle}>
                <div style={paymentPriceRowStyle}><span style={paymentLabelStyle}>{language === "zh" ? "方式一：支付宝" : "Option 1 · Alipay"}</span><strong style={priceStyle}>{alipayPrice}{language === "zh" ? "/年" : "/year"}</strong></div>
                <p style={bodyStyle}>{t.membership_page.alipay_order_hint}</p>
                <button
                  type="button"
                  onClick={() => void createOrder("alipay")}
                  disabled={creating !== null || !ALIPAY_PAYMENT_READY}
                  style={{
                    ...primaryButtonStyle,
                    opacity: ALIPAY_PAYMENT_READY ? 1 : 0.55,
                    cursor: ALIPAY_PAYMENT_READY ? "pointer" : "not-allowed",
                  }}
                >
                  {creating === "alipay"
                    ? t.membership_page.creating_order
                    : ALIPAY_PAYMENT_READY
                      ? t.membership_page.create_alipay_order
                      : t.membership_page.alipay_not_configured_action}
                </button>
                {!ALIPAY_PAYMENT_READY ? (
                  <div style={paymentUnavailableStyle}>
                    {t.membership_page.alipay_not_configured}
                  </div>
                ) : null}
              </article>

              <article style={paymentCardStyle}>
                <div style={paymentPriceRowStyle}><span style={paymentLabelStyle}>{language === "zh" ? "方式二：PayPal" : "Option 2 · PayPal"}</span><strong style={priceStyle}>{paypalPrice}{language === "zh" ? "/年" : "/year"}</strong></div>
                <p style={bodyStyle}>{paypalCopy.order_hint}</p>
                <button
                  type="button"
                  onClick={() => void createOrder("paypal")}
                  disabled={creating !== null || !paypalPaymentReady}
                  style={{
                    ...primaryButtonStyle,
                    opacity: paypalPaymentReady ? 1 : 0.55,
                    cursor: paypalPaymentReady ? "pointer" : "not-allowed",
                  }}
                >
                  {creating === "paypal"
                    ? t.membership_page.creating_order
                    : paypalPaymentReady
                      ? (language === "zh" ? "PayPal 付款" : "Pay with PayPal")
                      : paypalCopy.unavailable_action}
                </button>
                {!paypalPaymentReady ? (
                  <div style={paymentUnavailableStyle}>{paypalCopy.unavailable}</div>
                ) : null}
              </article>
            </section>
          ) : (
            <>
              <section style={app ? { ...appSectionStyle, background: orderCardStyle.background } : orderCardStyle}>
                {app ? (
                  <div style={appRowStyle}>
                    <span>{t.membership_page.order_number}</span>
                    <strong style={{color:"#243123", fontVariantNumeric:"tabular-nums", overflowWrap:"anywhere"}}>{order.order_number}</strong>
                  </div>
                ) : (
                <div style={orderHeaderStyle}>
                  <div>
                    <div style={summaryLabelStyle}>{t.membership_page.order_number}</div>
                    <strong style={orderNumberStyle}>{order.order_number}</strong>
                  </div>
                  <span style={orderStatusStyle(order.status)}>{orderStatusLabel}</span>
                </div>
                )}
                {app && order.status !== "pending_payment" && <span style={{...orderStatusStyle(order.status),justifySelf:"start"}}>{orderStatusLabel}</span>}
                <div style={app ? { ...orderMetaGridStyle, gap:"6px 10px" } : orderMetaGridStyle}>
                  <div style={app ? appRowStyle : undefined}><span>{t.membership_page.order_amount}</span><strong>{formatAmount(order)}</strong></div>
                  <div style={app ? appRowStyle : undefined}><span>{t.membership_page.payment_method_label}</span><strong>{order.payment_method === "alipay" ? t.profile.payment_methods.alipay : "PayPal"}</strong></div>
                  <div style={app ? appWideRowStyle : undefined}><span>{t.membership_page.payment_destination}</span><strong>{orderDestinationLabel}</strong></div>
                  {order.status === "pending_payment" && expiryText ? (
                    <div style={app ? appWideRowStyle : undefined}><span>{t.membership_page.order_expires_at}</span><strong>{expiryText}</strong></div>
                  ) : null}
                </div>
                {order.status === "pending_payment" ? (
                  <div style={app ? {...orderActionsStyle, justifyContent:"space-between"} : orderActionsStyle}>
                    {app && <span style={orderStatusStyle(order.status)}>{orderStatusLabel}</span>}
                    <button
                      type="button"
                      style={cancelOrderButtonStyle}
                      onClick={() => { if (userId && order.status === "pending_payment" && !canceling && !paypalStarting) setCancelTarget({ orderId: order.id, ownerId: userId }); }}
                      disabled={canceling || paypalStarting}
                    >
                      {canceling
                        ? t.membership_page.canceling_order
                        : t.membership_page.cancel_and_choose_again}
                    </button>
                  </div>
                ) : null}
                {order.status === "pending_payment" ? (
                  <div style={app ? {...expiryNoticeStyle,fontSize:14} : expiryNoticeStyle}>{app
                    ? (zh ? "订单有效期24小时，提交凭证或付款成功后不再过期" : "Orders expire in 24 hours unless proof is submitted or payment succeeds.")
                    : t.membership_page.order_expiry_notice}</div>
                ) : null}
              </section>

              {order.status === "submitted" ? (
                <section style={submittedCardStyle}>
                  <strong>{t.membership_page.submitted_title}</strong>
                  <p style={bodyStyle}>{t.membership_page.submitted_hint}</p>
                  <Link href="/profile" style={secondaryButtonStyle}>{t.membership_page.view_payment_status}</Link>
                </section>
              ) : (
                <>
                  {order.status === "needs_update" ? (
                    <section style={needsUpdateStyle}>
                      <strong>{t.membership_page.needs_update_title}</strong>
                      <div>{order.review_note || t.membership_page.needs_update_default}</div>
                    </section>
                  ) : null}

                  <section style={app ? appSectionStyle : stepCardStyle}>
                    {!app && <div style={stepNumberStyle}>1</div>}
                    <div>
                      <h2 style={stepTitleStyle}>{t.membership_page.complete_payment}</h2>
                      <p style={bodyStyle}>
                        {order.payment_method === "alipay"
                          ? app
                            ? (zh ? "请用支付宝扫码，在付款备注中粘贴自动复制的注册邮箱。" : "Scan with Alipay and paste the automatically copied registration email into the payment note.")
                            : (language === "zh" ? "请使用支付宝扫码付款，并在付款备注中填写注册邮箱。" : "Scan with Alipay and enter your registration email in the payment note.")
                          : paypalCopy.payment_steps}
                      </p>
                      {!app && order.payment_method === "alipay" ? (
                        orderDestinationReady ? (
                          <div style={{ display: "grid", gap: 6, marginTop: 10 }}>
                            <strong>{language === "zh" ? "付款备注（注册邮箱）" : "Payment note (registration email)"}</strong>
                            <div style={{display:"flex",alignItems:"center",gap:6,flexWrap:"wrap"}}><span style={emailStyle}>{userEmail}</span><button type="button" style={copyButtonStyle} onClick={() => void copyPaymentEmail()}>{language === "zh" ? "复制" : "Copy"}</button></div>
                          </div>
                        ) : null
                      ) : null}
                      {order.payment_method === "alipay" ? (
                        orderDestinationReady ? (
                          <div style={app ? { ...alipayQrPanelStyle, width:"100%", padding:0, border:0, gap:4, marginTop:6 } : alipayQrPanelStyle}>
                            <div style={alipayQrTitleStyle}>{t.membership_page.alipay_qr_title}</div>
                            <AlipayPaymentQrImage src={orderDestinationUrl} actionLabel={t.membership_page.domestic_payment_action} alt={t.membership_page.alipay_qr_alt} language={language} style={app ? { ...alipayQrImageStyle, width:"min(100%, 360px)", borderRadius:0 } : alipayQrImageStyle}/>
                            <div style={alipayPayeeStyle}>
                              <span>{t.membership_page.alipay_payee}</span>
                              <strong>{orderDestinationLabel}</strong>
                              {app && <strong style={{color:"#243123", fontSize:16}}>{formatAmount(order)}</strong>}
                            </div>
                          </div>
                        ) : (
                          <div style={paymentUnavailableStyle}>
                            {t.membership_page.alipay_not_configured}
                          </div>
                        )
                      ) : (
                        <div style={{ display: "grid", gap: 9, marginTop: 12 }}>
                          <button
                            type="button"
                            onClick={() => void startPayPalCheckout()}
                            disabled={paypalStarting || !paypalPaymentReady}
                            style={{
                              ...primaryButtonStyle,
                              opacity: paypalStarting || !paypalPaymentReady ? 0.55 : 1,
                              cursor: paypalPaymentReady ? "pointer" : "not-allowed",
                            }}
                          >
                            {paypalStarting
                              ? paypalCopy.opening_paypal
                              : paypalPaymentReady
                                ? t.membership_page.overseas_payment_action
                                : paypalCopy.unavailable_action}
                          </button>
                          <div style={paypalAutoNoticeStyle}>
                            {paypalPaymentReady
                              ? paypalCopy.auto_notice
                              : paypalCopy.unavailable}
                          </div>
                        </div>
                      )}
                    </div>
                  </section>

                  {order.payment_method === "alipay" ? (
                    <section style={app ? appSectionStyle : stepCardStyle}>
                      {!app && <div style={stepNumberStyle}>2</div>}
                      <div style={{ minWidth: 0 }}>
                        <h2 style={stepTitleStyle}>{t.membership_page.upload_payment_proof}</h2>
                        <p style={bodyStyle}>{app
                          ? (zh ? "上传支付宝付款成功的账单详情截图，仅管理员可见" : "Upload a screenshot of the successful Alipay transaction details. Only administrators can view it.")
                          : t.membership_page.upload_payment_proof_hint}</p>

                        <input
                          id="payment-proof"
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={selectProof}
                          hidden aria-label={t.membership_page.payment_proof}
                        />
                        {proofFile ? <div style={app ? {...fileNameStyle, margin:"6px 0 0",fontSize:14} : fileNameStyle}>{proofFile.name}</div> : null}
                        <div style={{display:"flex",alignItems:"center",gap:8}}><button type="button" onClick={() => proofFile ? void submitProof() : document.getElementById("payment-proof")?.click()} disabled={submitting} style={app ? {...primaryButtonStyle, width:"100%", marginTop:8} : primaryButtonStyle}>
                          {submitting ? t.membership_page.submitting_order : (language === "zh" ? "提交付款凭证" : "Submit payment proof")}
                        </button></div>
                        {!app && <button type="button" aria-expanded={example} style={{...copyButtonStyle,marginTop:10}} onClick={() => setExample(!example)}>{language === "zh" ? "凭证示例" : "Example receipt"}</button>}
                        {!app && example && <p style={bodyStyle}>{language === "zh" ? "请在支付宝账单中打开本次交易的真实付款成功详情并截图，须显示收款方、金额、付款时间和交易状态。真实截图示例暂未提供。" : "Open the actual successful transaction in Alipay and take a screenshot showing payee, amount, payment time and status. A real example is not yet available."}</p>}
                      </div>
                    </section>
                  ) : null}
                </>
              )}
            </>
          )}

        </>
      )}
      {copied && <ConfirmDialog open title={language === "zh" ? "邮箱已复制" : "Email copied"} message={language === "zh" ? "用户邮箱已复制，请在支付订单的备注中粘贴邮箱。" : "Paste the copied email in the payment note."} confirmText={t.confirm} cancelText={t.cancel} onClose={() => setCopied(false)} onConfirm={() => setCopied(false)} />}
      <ConfirmDialog
        open={cancelCurrent}
        title={t.membership_page.cancel_and_choose_again}
        message={t.membership_page.cancel_order_confirm}
        confirmText={canceling ? t.membership_page.canceling_order : t.confirm}
        cancelText={t.cancel}
        confirmDisabled={canceling}
        cancelDisabled={canceling}
        danger
        onClose={() => setCancelTarget(null)}
        onConfirm={cancelPendingOrder}
      />
    </main>
  );
}

const pageStyle: CSSProperties = { width: "min(100%, 760px)", margin: "0 auto", padding: "14px 14px 40px" };
const backRowStyle: CSSProperties = { marginBottom: 14 };
const backLinkStyle: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 5, color: "#63745e", fontSize: 14, fontWeight: 700, textDecoration: "none" };
const heroStyle: CSSProperties = { marginBottom: 16 };
const eyebrowStyle: CSSProperties = { color: "#5f7d4c", fontSize: 13, fontWeight: 800, marginBottom: 5 };
const titleStyle: CSSProperties = { margin: 0, color: "#1f2a1f", fontSize: 24, lineHeight: 1.25 };
const subtitleStyle: CSSProperties = { margin: "7px 0 0", color: "#687563", fontSize: 14, lineHeight: 1.6 };
const cardStyle: CSSProperties = { display: "grid", gap: 10, marginBottom: 10, padding: 13, border: "1px solid #dfe8d8", borderRadius: 16, background: "#fff", color: "#596554" };
const cardTitleStyle: CSSProperties = { margin: 0, color: "#243123", fontSize: 16, lineHeight: 1.4 };
const summaryLabelStyle: CSSProperties = { color: "#7a8774", fontSize: 12 };
const emailStyle: CSSProperties = { overflowWrap: "anywhere" };
const paymentGridStyle: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 12, marginBottom: 12 };
const paymentCardStyle: CSSProperties = { ...cardStyle, marginBottom: 0, alignContent: "start", background: "#fffdf7", borderColor: "#eadfbd" };
const paymentLabelStyle: CSSProperties = { color: "#6f5b24", fontSize: 14, fontWeight: 800 };
const paymentPriceRowStyle: CSSProperties = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, flexWrap: "nowrap", whiteSpace: "nowrap" };
const priceStyle: CSSProperties = { color: "#243123", fontSize: 15, fontWeight: 800, whiteSpace: "nowrap" };
const bodyStyle: CSSProperties = { margin: 0, color: "#6f6655", fontSize: 14, lineHeight: 1.65, overflowWrap: "anywhere" };
const primaryButtonStyle: CSSProperties = { minHeight: 44, display: "inline-flex", alignItems: "center", justifyContent: "center", border: 0, borderRadius: 999, background: "#3f7d3d", color: "#fff", fontSize: 14, fontWeight: 800, textAlign: "center", textDecoration: "none", padding: "8px 16px", cursor: "pointer" };
const secondaryButtonStyle: CSSProperties = { ...primaryButtonStyle, width: "100%", border: "1px solid #d7e5d0", background: "#fff", color: "#355235" };
const errorStyle: CSSProperties = { marginBottom: 12, padding: "10px 12px", borderRadius: 14, border: "1px solid #efc9bd", background: "#fff6f2", color: "#a04431", fontSize: 14, lineHeight: 1.55 };
const paymentUnavailableStyle: CSSProperties = { padding: "9px 11px", borderRadius: 12, border: "1px solid #ead7b9", background: "#fffaf0", color: "#81653b", fontSize: 13, lineHeight: 1.5 };
const alipayQrPanelStyle: CSSProperties = { width: "min(100%, 360px)", display: "grid", justifyItems: "center", gap: 10, marginTop: 12, padding: 14, border: "1px solid #dce8d7", borderRadius: 16, background: "#fff" };
const alipayQrTitleStyle: CSSProperties = { color: "#2d422c", fontSize: 15, fontWeight: 850, textAlign: "center" };
const alipayQrImageStyle: CSSProperties = { width: "min(100%, 320px)", height: "auto", display: "block", objectFit: "contain", borderRadius: 12, background: "#fff" };
const alipayPayeeStyle: CSSProperties = { display: "flex", alignItems: "baseline", justifyContent: "center", gap: 6, color: "#6f7b69", fontSize: 13, textAlign: "center", flexWrap: "wrap" };
const appSectionStyle: CSSProperties = { ...cardStyle, padding:"10px 12px", gap:6, marginBottom:7, fontSize:14, lineHeight:1.45, border:0, borderRadius:12, overflowWrap:"anywhere" };
const appRowStyle: CSSProperties = { display:"flex", alignItems:"baseline", gap:"2px 8px", flexWrap:"wrap", minWidth:0 };
const appWideRowStyle: CSSProperties = { ...appRowStyle, gridColumn:"1 / -1" };
const orderCardStyle: CSSProperties = { ...cardStyle, background: "#f8fbf5", borderColor: "#cfe0c6" };
const orderHeaderStyle: CSSProperties = { display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 };
const orderNumberStyle: CSSProperties = { display: "block", marginTop: 3, color: "#243123", fontSize: 18, overflowWrap: "anywhere" };
const orderStatusStyle = (status: PaymentOrderStatus): CSSProperties => ({ flexShrink: 0, padding: "5px 9px", borderRadius: 999, color: status === "needs_update" ? "#9d4a27" : "#3f6f3e", background: status === "needs_update" ? "#fff0e7" : "#eaf4e5", fontSize: 12, fontWeight: 800 });
const orderMetaGridStyle: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 };
const orderActionsStyle: CSSProperties = { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" };
const copyButtonStyle: CSSProperties = { justifySelf: "start", border: "1px solid #d4dfce", borderRadius: 999, background: "#fff", color: "#40613f", padding: "7px 12px", fontSize: 13, fontWeight: 800 };
const cancelOrderButtonStyle: CSSProperties = { ...copyButtonStyle, color: "#9a4f3d", borderColor: "#ead2ca", cursor: "pointer" };
const expiryNoticeStyle: CSSProperties = { color: "#7a6b4f", fontSize: 12, lineHeight: 1.55 };
const stepCardStyle: CSSProperties = { ...cardStyle, gridTemplateColumns: "32px minmax(0, 1fr)", alignItems: "start" };
const stepNumberStyle: CSSProperties = { width: 30, height: 30, display: "flex", alignItems: "center", justifyContent: "center", borderRadius: "50%", color: "#fff", background: "#547d4d", fontSize: 14, fontWeight: 900 };
const stepTitleStyle: CSSProperties = { margin: "2px 0 6px", color: "#243123", fontSize: 16 };
const paypalAutoNoticeStyle: CSSProperties = { color: "#5f7059", fontSize: 12, lineHeight: 1.55 };
const fileNameStyle: CSSProperties = { margin: "-4px 0 10px", color: "#6c7867", fontSize: 12, overflowWrap: "anywhere" };
const submittedCardStyle: CSSProperties = { ...cardStyle, background: "#f5faf2", borderColor: "#bfd8b5", color: "#355235" };
const needsUpdateStyle: CSSProperties = { ...cardStyle, background: "#fff6ef", borderColor: "#edc7ad", color: "#8d4729", lineHeight: 1.55 };
