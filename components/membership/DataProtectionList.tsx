import type { CSSProperties, ReactNode } from "react";
import { useLanguage } from "@/lib/i18n/useLanguage";

const DATA_PROTECTION_ITEM_INDICES = [0, 3, 5, 6];

const EMPHASIZED_PHRASES = {
  zh: [
    ["不因会员到期而自动清除"],
    ["不因降级改变历史照片画质"],
    ["恢复相应容量和会员权益", "不需要重新创建历史资料"],
    ["自动结束", "文字和照片保留", "手动重新发布"],
  ],
  en: [
    ["is not automatically removed when your membership expires"],
    ["Downgrading does not change the quality of existing photos."],
    ["the corresponding storage and benefits are restored", "without recreating historical data"],
    ["end automatically", "text and photos are kept", "republish them manually"],
  ],
};

export default function DataProtectionList({ style }: { style: CSSProperties }) {
  const { language, t } = useLanguage();
  const items = t.membership_page.data_protection_items.filter((_, index) =>
    DATA_PROTECTION_ITEM_INDICES.includes(index),
  );
  const phrases = language === "zh" ? EMPHASIZED_PHRASES.zh : EMPHASIZED_PHRASES.en;

  return (
    <ol style={style}>
      {items.map((item, index) => (
        <li key={index}>{emphasizeDataProtectionText(item, phrases[index] || [])}</li>
      ))}
    </ol>
  );
}

function emphasizeDataProtectionText(text: string, phrases: string[]): ReactNode {
  const matches = phrases
    .map((phrase) => ({ phrase, start: text.indexOf(phrase) }))
    .filter((match) => match.start >= 0)
    .sort((a, b) => a.start - b.start);
  if (matches.length === 0) return text;

  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const match of matches) {
    if (match.start < cursor) continue;
    if (match.start > cursor) parts.push(text.slice(cursor, match.start));
    parts.push(<strong key={`${match.start}-${match.phrase}`}>{match.phrase}</strong>);
    cursor = match.start + match.phrase.length;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts;
}
