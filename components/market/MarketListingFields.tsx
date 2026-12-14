"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  formatMarketTransactionMethods, getMarketPostTypeOptions, getMarketTransactionMethodOptions,
  marketTypeHasPrice, type MarketPostType, type MarketTransactionMethod,
} from "@/lib/market-types";
import { useLanguage } from "@/lib/i18n/useLanguage";

type Styles = { labelStyle: CSSProperties; inputStyle: CSSProperties };
export function MarketTypePriceFields({ type, price, setType, setPrice, labelStyle, inputStyle }: Styles & {
  type: MarketPostType;
  price: string;
  setType: (value: MarketPostType) => void;
  setPrice: (value: string) => void;
}) {
  const { language, t } = useLanguage();
  return <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 35%) minmax(0, 1fr)", gap: 8, alignItems: "end" }}>
    <label style={{ minWidth: 0 }}>
      <span style={labelStyle}>{t.market.type} *</span>
      <select required value={type} style={inputStyle} onChange={e => setType(e.target.value as MarketPostType)}>
        {getMarketPostTypeOptions(language).map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
    {marketTypeHasPrice(type) ? <label style={{ minWidth: 0 }}>
      <span style={labelStyle}>{t.market.price}</span>
      <input type="text" value={price} onChange={e => setPrice(e.target.value)} placeholder={t.market.price_placeholder} style={inputStyle} />
    </label> : null}
  </div>;
}

export function MarketTransactionFields({ methods, place, setMethods, setPlace, labelStyle, inputStyle }: Styles & {
  methods: MarketTransactionMethod[];
  place: string;
  setMethods: (value: MarketTransactionMethod[]) => void;
  setPlace: (value: string) => void;
}) {
  const { language, t } = useLanguage();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside, true);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside, true);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);
  return <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 8, alignItems: "end" }}>
    <div style={{ minWidth: 0 }}>
      <span style={labelStyle}>{t.market.transaction_method}</span>
      <details ref={menuRef} open={open} style={{ position: "relative" }}>
        <summary onClick={event => { event.preventDefault(); setOpen(value => !value); }} style={{ ...inputStyle, cursor: "pointer", minHeight: 36, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} aria-label={t.market.transaction_method}>
          {formatMarketTransactionMethods(methods, language) || (language === "zh" ? "选择交货方式" : "Select delivery method")}
        </summary>
        <div data-ls-dropdown="delivery" style={{ position: "absolute", top: "100%", left: 0, zIndex: 10, minWidth: "100%", width: "max-content", maxWidth: "calc(100vw - 40px)", background: "#fff", padding: 8, border: "1px solid #d8e3d3", borderRadius: 8, boxShadow: "0 3px 12px #0002", display: "grid", gap: 8 }}>
          {getMarketTransactionMethodOptions(language).map(option => <label key={option.value} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}>
            <input type="checkbox" checked={methods.includes(option.value)} onChange={e => setMethods(e.target.checked ? [...methods, option.value] : methods.filter(value => value !== option.value))} />
            {option.label}
          </label>)}
        </div>
      </details>
    </div>
    <label style={{ minWidth: 0 }}>
      <span style={labelStyle}>{t.market.transaction_place}</span>
      <input value={place} onChange={e => setPlace(e.target.value)} style={inputStyle} />
    </label>
  </div>;
}
