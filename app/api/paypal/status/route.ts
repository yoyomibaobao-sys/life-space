import { NextResponse } from "next/server";
import { isPayPalLivePaymentsEnabled } from "@/lib/paypal-runtime";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json(
    { enabled: isPayPalLivePaymentsEnabled() },
    { headers: { "Cache-Control": "no-store" } }
  );
}
