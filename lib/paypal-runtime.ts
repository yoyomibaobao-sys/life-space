export type PayPalRuntimeEnvironment = Record<string, string | undefined>;

function isEnabledFlag(value: string | undefined) {
  return value?.trim().toLowerCase() === "true";
}

function isHttpsOrigin(value: string | undefined) {
  if (!value?.trim()) return false;

  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === "https:" && parsed.origin === value.trim();
  } catch {
    return false;
  }
}

/**
 * The Live checkout gate is intentionally fail-closed.
 * Both independent flags, the Live environment, and every server credential
 * must be present before checkout or the browser return route may capture.
 */
export function isPayPalLivePaymentsEnabled(
  env: PayPalRuntimeEnvironment = process.env
) {
  const hasSupabaseUrl = Boolean(
    env.SUPABASE_URL?.trim() || env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  );
  const requiredValues = [
    env.PAYPAL_CLIENT_ID,
    env.PAYPAL_CLIENT_SECRET,
    env.PAYPAL_WEBHOOK_ID,
    env.SUPABASE_SERVICE_ROLE_KEY,
  ];

  return (
    isEnabledFlag(env.PAYPAL_ENABLED) &&
    isEnabledFlag(env.NEXT_PUBLIC_PAYPAL_ENABLED) &&
    env.PAYPAL_ENV?.trim().toLowerCase() === "live" &&
    isHttpsOrigin(env.PAYPAL_SITE_ORIGIN) &&
    hasSupabaseUrl &&
    requiredValues.every((value) => Boolean(value?.trim()))
  );
}
