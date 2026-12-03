export function normalizeSupportedVideoUrl(value: string) {
  const input = value.trim();
  if (!input || input.length > 2048) return null;

  try {
    const shared = input.match(/^【[^【】\r\n]+】\s+(https:\/\/\S+)$/u);
    const url = new URL(shared?.[1] || input);
    if (url.protocol !== "https:") return null;
    if (url.username || url.password || url.port) return null;

    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    const youtubeHosts = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"]);
    const bilibiliHosts = new Set(["bilibili.com", "www.bilibili.com", "m.bilibili.com", "b23.tv", "bili2233.cn"]);
    const youtube = youtubeHosts.has(host) && (
      host === "youtu.be"
        ? /^\/[A-Za-z0-9_-]+\/?$/.test(url.pathname)
        : (url.pathname === "/watch" && Boolean(url.searchParams.get("v"))) ||
          /^\/(shorts|live|embed)\/[A-Za-z0-9_-]+\/?$/.test(url.pathname)
    );
    const bilibili = bilibiliHosts.has(host) && (
      (host === "b23.tv" || host === "bili2233.cn")
        ? /^\/[A-Za-z0-9_-]+\/?$/.test(url.pathname)
        : /^\/video\/(BV[A-Za-z0-9]+|av[0-9]+)\/?$/i.test(url.pathname)
    );
    if (!youtube && !bilibili) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function getVideoPlatformLabel(value: string, language: "zh" | "en" = "zh") {
  const normalized = normalizeSupportedVideoUrl(value);
  if (!normalized) return language === "en" ? "External video" : "外部视频";
  const host = new URL(normalized).hostname.toLowerCase();
  return host === "youtu.be" || host.endsWith("youtube.com")
    ? "YouTube"
    : language === "en" ? "Bilibili" : "哔哩哔哩";
}
