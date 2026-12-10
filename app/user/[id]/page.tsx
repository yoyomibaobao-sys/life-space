"use client";
import { useParams, useRouter } from "next/navigation";
import UserSpaceContent from "@/components/user-space/UserSpaceContent";

export default function UserSpacePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  return <UserSpaceContent key={id} userId={id} onLogin={href => router.push(href)} />;
}
