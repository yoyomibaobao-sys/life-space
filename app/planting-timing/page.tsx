"use client";

import { useRouter } from "next/navigation";
import PlantingTiming from "@/components/plant/PlantingTiming";

export default function PlantingTimingPage() {
  const router = useRouter();
  return (
    <PlantingTiming
      onBack={() => router.push("/plant")}
      onOpen={(href) => router.push(href)}
    />
  );
}
