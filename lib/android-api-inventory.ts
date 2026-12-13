// Contract for every current Next route handler. Adding a handler requires
// classifying it before any bundled Android caller may use it.
export const androidNextApiInventory = {
  "/api/planting-timing": "android-native",
  "/api/health": "android-public-native",
  "/api/auth/session": "web-only", // desktop-only HttpOnly SSR session mirror; Android retains protected startup storage
  "/api/archives/[id]": "android-native",
  "/api/records/[id]": "android-native",
  "/api/media/[id]": "android-native",
  "/api/media/verify-record-photo": "android-native", // owner reservation verification, Bearer-only native transport
  "/api/media/record-image": "android-public-native", // opt-in same-origin image GET, guest/public or owner after server authorization
  "/api/trash": "android-native",
  "/api/trash/empty": "android-native",
  "/api/trash/purge": "android-native",
  "/api/trash/restore": "android-native",
  "/api/trash/retry": "android-native",
  "/api/export/my-records": "android-native-binary", // HTTPS environment probe, Bearer auth and native document save
  "/api/account/delete": "web-only",
  "/api/admin/memberships/delete": "web-only",
  "/api/paypal/status": "android-native",
  "/api/paypal/checkout": "android-native",
  "/api/paypal/return": "web-only",
  "/api/paypal/webhook": "server-only",
  "/api/market/posts/[id]": "web-only",
  "/api/market/posts/[id]/cover": "web-only",
  "/api/market/media/[id]": "web-only",
  "/api/download/android": "web-only",
  "/api/internal/storage-deletion-worker": "server-only",
} as const;

export type AndroidApiDisposition = typeof androidNextApiInventory[keyof typeof androidNextApiInventory];
