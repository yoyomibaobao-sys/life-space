"use client";

import { Browser } from "@capacitor/browser";
import MarketDetailController from "@/components/market/MarketDetailController";

export default function AndroidMarketDetailController({ id, online, onBack, onReady }: {
  onReady?: () => void;
  id: string;
  online: boolean;
  onBack: () => void;
}) {
  return <div data-android-market-detail="true">
    <MarketDetailController android id={id} onReady={onReady} online={online} onBack={onBack} onDeleted={onBack}
      onExternalLink={(url) => { void Browser.open({ url }); }} />
  </div>;
}
