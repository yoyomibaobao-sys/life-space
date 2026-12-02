import { Suspense } from "react";
import WebSupportCenter from "@/components/support/WebSupportCenter";

export default function FeedbackPage() {
  return <Suspense fallback={<p role="status">…</p>}><WebSupportCenter kind="feedback" /></Suspense>;
}
