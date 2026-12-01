import { Suspense } from "react";
import WebSupportCenter from "@/components/support/WebSupportCenter";

export default function ReportPage() {
  return <Suspense fallback={<p role="status">…</p>}><WebSupportCenter kind="report" /></Suspense>;
}
