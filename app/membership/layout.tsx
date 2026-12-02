import type { ReactNode } from "react";
import { buildPublicPageMetadata } from "@/lib/public-page-metadata";

export const metadata = buildPublicPageMetadata(
  "会员类别与权限",
  "了解 LifeSpace·自然的Free 长期免费 30MB 云空间、Plus 1GB 云空间、公开互动和付款规则。",
  "/membership",
);

export default function MembershipLayout({ children }: { children: ReactNode }) {
  return children;
}
