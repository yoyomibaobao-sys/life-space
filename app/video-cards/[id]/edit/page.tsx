"use client";

import { useParams } from "next/navigation";
import VideoCardEditor from "@/components/video-card/VideoCardEditor";

export default function EditVideoCardPage() {
  const params = useParams<{ id: string }>();
  return <VideoCardEditor cardId={params.id} />;
}
