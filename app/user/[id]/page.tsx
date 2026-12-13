"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useParams, useRouter } from "next/navigation";
import UserSpaceContent from "@/components/user-space/UserSpaceContent";

export default function UserSpacePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [publicId, setPublicId] = useState<string | null>(null);
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_, session) => {
      if (session?.user.id === id) {
        setPublicId(null);
        router.replace("/archive");
      } else {
        setPublicId(id);
      }
    });
    return () => subscription.unsubscribe();
  }, [id, router]);
  if (publicId !== id) return null;
  return <UserSpaceContent key={id} userId={id} onLogin={href => router.push(href)} />;
}
