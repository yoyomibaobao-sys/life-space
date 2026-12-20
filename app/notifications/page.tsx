"use client";

import { useRouter } from "next/navigation";
import NotificationsContent from "@/components/NotificationsContent";

export default function NotificationsPage() {
  const router = useRouter();
  return <NotificationsContent router={router} />;
}
