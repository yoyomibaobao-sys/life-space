"use client";

import { useEffect, useMemo, useState } from "react";
import type { Language } from "@/lib/i18n";
import { EMPTY_PLANTING_REGION, type PlantingRegion } from "@/lib/planting-region";
import countries from "@/public/planting-regions/countries.json";
import { getCountryName } from "@/lib/region-shared";

type RegionCatalog = Record<string, Record<string, string[]>>;
type WorldCatalog = Record<string, Record<string, string[]>>;
const countryNames = countries as Record<string, string>;
let chinaPromise: Promise<RegionCatalog> | undefined;
let worldPromise: Promise<WorldCatalog> | undefined;
async function fetchCatalog<T>(name: string): Promise<T> {
  const response = await fetch("/planting-regions/" + name + ".json");
  if (!response.ok) throw Error("region_catalog_unavailable");
  return response.json() as Promise<T>;
}
function catalogFor(code: string): Promise<RegionCatalog> {
  if (code === "CN") return chinaPromise ??= fetchCatalog<RegionCatalog>("china").catch(e => { chinaPromise = undefined; throw e; });
  return (worldPromise ??= fetchCatalog<WorldCatalog>("world").catch(e => { worldPromise = undefined; throw e; }))
    .then(world => Object.fromEntries(Object.entries(world[code] || {}).map(([region, cities]) => [region, Object.fromEntries(cities.map(city => [city, []]))])));
}
function matchChoice(value: string, choices: string[], china: boolean): string {
  if (choices.includes(value)) return value;
  if (!value || !china) return "";
  const matches = choices.filter(option => option.startsWith(value) && /^(?:省|市|自治区|壮族自治区|回族自治区|维吾尔自治区|特别行政区)$/.test(option.slice(value.length)));
  return matches.length === 1 ? matches[0] : "";
}
export default function PlantingRegionField({ value, onChange, language, required = false, disabled = false, inline = false, hideLegend = false }: {
  value: PlantingRegion | null;
  onChange: (value: PlantingRegion) => void;
  language: Language;
  required?: boolean;
  disabled?: boolean;
  inline?: boolean;
  hideLegend?: boolean;
}) {
  const en = language === "en", draft = value || EMPTY_PLANTING_REGION;
  const code = draft.country_code, china = code === "CN";
  const [result, setResult] = useState<{code: string; catalog: RegionCatalog; failed?: boolean} | null>(null);
  const [level, setLevel] = useState(0);
  const [retry, setRetry] = useState(0);
  const catalog = result?.code === code ? result.catalog : null;
  const failed = result?.code === code && result.failed;
  const names = useMemo(() => {
    const locale = en ? "en" : "zh-Hans", display = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames([locale], { type: "region" }) : null;
    return Object.keys(countryNames).map(code => ({code, label: display?.of(code) || getCountryName(code, countryNames[code], language)})).sort((a,b) => a.code === "CN" ? -1 : b.code === "CN" ? 1 : a.label.localeCompare(b.label, locale));
  }, [en]);
  useEffect(() => {
    if (!code || !countryNames[code]) return;
    let live = true;
    catalogFor(code).then(c => { if(live) setResult({code,catalog:c}); }, () => { if(live) setResult({code,catalog:{},failed:true}); });
    return () => { live = false; };
  }, [code, retry]);
  const regions = Object.keys(catalog || {}), region = matchChoice(draft.region_name, regions, china);
  const cities = Object.keys(catalog?.[region] || {}), city = matchChoice(draft.city_name, cities, china);
  const districts = catalog?.[region]?.[city] || [];
  // Canonicalize only an editable draft; the old stored location remains intact until a successful explicit save.
  useEffect(() => {
    if (!catalog || failed) return;
    const district = china && draft.district_name && !districts.includes(draft.district_name) ? "" : draft.district_name || "";
    if (region !== draft.region_name || city !== draft.city_name || district !== (draft.district_name || "")) onChange({...draft,region_name:region,city_name:city,district_name:district});
  }, [catalog, failed, region, city, draft, onChange, china, districts]);
  const blank = en ? "Select" : "请选择", unavailable = Boolean(code && (!catalog || failed));
  const choose = (key: "region_name" | "city_name" | "district_name", next: string) => onChange({...draft,[key]:next,...(key === "region_name" ? {city_name:"",district_name:""} : key === "city_name" ? {district_name:""} : {})});
  const labelStyle = inline ? { minWidth: 0, fontSize: 0, lineHeight: 0 } : defaultLabelStyle;
  const inputStyle = inline ? { ...defaultInputStyle, minHeight: 28, height: 28, padding: "0 3px", fontSize: 13, lineHeight: "normal" } : defaultInputStyle;
  const hintStyle = inline ? { ...defaultHintStyle, position: "absolute" as const, background: "#fff", padding: 4 } : defaultHintStyle;
  return <fieldset disabled={disabled} style={{border:0,padding:0,margin:0,minWidth:0}}>
    {hideLegend ? <legend style={{position:"absolute",width:1,height:1,overflow:"hidden",clip:"rect(0 0 0 0)"}}>{en?"Planting region":"种植地区"}{required?" *":""}</legend> : <legend style={{fontSize:14,fontWeight:600,marginBottom:5}}>{en?"Planting region":"种植地区"}{required?" *":""}</legend>}
    <div style={inline ? { display: "grid", gridTemplateColumns: "minmax(0, 36%) minmax(0, 1fr)", gap: 6 } : {display:"grid",gridTemplateColumns:"repeat(2, minmax(0, 1fr))",gap:8}}>
      {inline && (
        <select aria-label={en ? "Location level" : "种植地区层级"} value={level}
          onChange={event => setLevel(Number(event.target.value))} style={inputStyle}>
          <option value={0}>{en ? "Country" : "国家"}</option>
          <option value={1} disabled={!code}>{en ? "State" : "省／州"}</option>
          <option value={2} disabled={!region}>{en ? "City" : "城市"}</option>
          <option value={3} disabled={!city}>{en ? "District" : "区县"}</option>
        </select>
      )}
      <label hidden={inline && level !== 0} style={labelStyle}>{en?"Country / region":"国家／地区"}{required?" *":""}
        <select required={required} aria-label={en?"Country / region":"国家／地区"} value={code} onChange={e=>{const next=e.target.value;if(inline && next) setLevel(1);setResult(null);onChange({...draft,country_code:next,country_name:getCountryName(next,names.find(n=>n.code===next)?.label||"",language),region_name:"",city_name:"",district_name:""})}} style={inputStyle}>
          <option value="">{blank}</option>{code&&!countryNames[code]&&<option value={code} disabled>{draft.country_name||code}</option>}{names.map(n=><option key={n.code} value={n.code}>{n.label}</option>)}
        </select>
      </label>
      <label hidden={inline && level !== 1} style={labelStyle}>{en?"State / province":"省／州"}{required?" *":""}
        <select required={required} aria-label={en?"State / province":"省／州"} value={region} disabled={!code||unavailable} onChange={e=>{choose("region_name",e.target.value); if(inline && e.target.value) setLevel(2);}} style={inputStyle}><option value="">{blank}</option>{regions.map(n=><option key={n} value={n}>{n}</option>)}</select>
      </label>
      <label hidden={inline && level !== 2} style={labelStyle}>{en?"City / municipality":"城市"}{required?" *":""}
        <select required={required} aria-label={en?"City / municipality":"城市"} value={city} disabled={!region||unavailable} onChange={e=>choose("city_name",e.target.value)} style={inputStyle}><option value="">{blank}</option>{cities.map(n=><option key={n} value={n}>{n}</option>)}</select>
      </label>
      <label hidden={inline && level !== 3} style={labelStyle}>{en?"District (optional)":"区县（选填）"}
        {china ? <select aria-label={en?"District":"区县"} value={draft.district_name||""} disabled={!city||unavailable||!districts.length} onChange={e=>choose("district_name",e.target.value)} style={inputStyle}><option value="">{en?"Optional":"选填"}</option>{districts.map(n=><option key={n} value={n}>{n}</option>)}</select> : <input aria-label={en?"District":"区县"} value={draft.district_name||""} disabled={!city||unavailable} maxLength={80} onChange={e=>choose("district_name",e.target.value)} placeholder={en?"Optional":"选填"} style={inputStyle}/>}
      </label>
    </div>
    {failed ? <p role="alert" style={hintStyle}>{en?"Location list unavailable. ":"地区列表读取失败。"}<button type="button" onClick={()=>{setResult(null);setRetry(n=>n+1)}}>{en?"Retry":"重试"}</button></p> : code&&!catalog&&countryNames[code] ? <p role="status" style={hintStyle}>{en?"Loading locations…":"正在读取地区…"}</p> : code&&catalog&&!regions.length ? <p role="status" style={hintStyle}>{en?"No supported city data for this region yet.":"该地区暂未收录城市数据。"}</p> : null}
  </fieldset>;
}
const defaultLabelStyle={display:"grid",gridTemplateRows:"1fr auto",gap:4,minWidth:0,fontSize:13,color:"#60735c"};
const defaultInputStyle={boxSizing:"border-box" as const,width:"100%",minWidth:0,minHeight:44,padding:"8px 10px",border:"1px solid #d9e2d4",borderRadius:10,background:"#fff",color:"#263a28",fontSize:15};
const defaultHintStyle={fontSize:12,color:"#60735c",margin:"6px 0 0"};
