// Only return local copy. Provider messages can contain implementation details.
export function authNotice(detail: string, language: string, action: "login" | "register" | "send") {
  const zh = language === "zh";
  if (/rate.limit|too many|after \d+ seconds/i.test(detail))
    return zh ? "操作频繁，请稍后再试。" : "Too many attempts. Try again later.";
  if (/captcha|turnstile/i.test(detail))
    return zh ? "验证未完成，请刷新后重新验证。若仍失败，请稍后再试。" : "Verification failed. Refresh and try again, or try later.";
  if (/invalid.*email|email.*invalid/i.test(detail))
    return zh ? "请检查邮箱地址。" : "Check your email address.";
  if (/network|failed to fetch|timeout/i.test(detail))
    return zh ? "连接失败，请检查网络后重试。" : "Check your connection and try again.";
  if (action === "send") return zh ? "邮件发送未确认，请先查看收件箱和垃圾邮件，稍后再试。" : "Delivery unconfirmed. Check your inbox and spam before retrying.";
  if (action === "register") return zh ? "暂时无法完成注册，请稍后再试。" : "Could not complete registration. Try again later.";
  return zh ? "暂时无法登录，请稍后再试。" : "Could not sign in. Try again later.";
}

export function photoNotice(done: number, total: number, language: string, success: string) {
  if (done === total) return success;
  return language === "zh"
    ? `已添加 ${done} 张，另有 ${total - done} 张未确认。请先查看记录，再补传缺少的图片。`
    : `${done} added, ${total - done} unconfirmed. Check the record before adding missing photos.`;
}

export function marketImageNotice(error: unknown, language: string, copy: {
  image_state_pending: string; image_save_failed: string; image_upload_failed: string;
}) {
  const message = error instanceof Error ? error.message : "";
  if (message === copy.image_state_pending) return copy.image_state_pending;
  if (message === copy.image_save_failed) return copy.image_save_failed;
  if (message === "云空间容量不足，请先清理图片或调整空间容量。")
    return language === "zh" ? "云空间不足，请先清理图片或增加容量。" : "Free up cloud space or increase your storage.";
  if (message === "当前云空间状态暂不能上传图片。")
    return language === "zh" ? "暂时无法上传图片，请检查会员状态。" : "Check your membership before uploading photos.";
  return copy.image_upload_failed;
}

export function connectionNotice(state: {status: string; transportStatus: string}, language: string) {
  const zh = language === "zh";
  if (state.status === "checking") return zh ? "正在检查连接，请稍后再试。" : "Checking connection. Try again shortly.";
  if (state.transportStatus === "disconnected") return zh ? "手机未联网，请连接网络后重试。" : "Connect to the internet and try again.";
  if (state.status === "offline") return zh ? "暂时无法连接服务，请稍后重试。" : "Service unavailable. Try again later.";
  return zh ? "连接已恢复，请重试。" : "Connection restored. Try again.";
}
