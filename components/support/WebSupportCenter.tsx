"use client";
import { useSearchParams } from "next/navigation";
import SupportCenter from "./SupportCenter";
import type { SupportSubmissionKind } from "@/lib/support-submissions";

export default function WebSupportCenter({ kind }: { kind: SupportSubmissionKind }) {
  const params = useSearchParams();
  return <SupportCenter kind={kind} initialTarget={params?.get("target") || ""} initialSubmission={params?.get("submission") || ""} />;
}
