import type { ReactNode } from "react";
import { buildPublicPageMetadata } from "@/lib/public-page-metadata";

export const metadata = buildPublicPageMetadata(
  "隐私与服务说明",
  "查看 LifeSpace·自然的隐私说明、服务条款与运营联系信息。",
  "/legal",
);

export default function LegalLayout({ children }: { children: ReactNode }) {
  return children;
}
