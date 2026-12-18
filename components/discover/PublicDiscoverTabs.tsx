"use client";
import Link from "next/link";
import { useLanguage } from "@/lib/i18n/useLanguage";
export default function PublicDiscoverTabs({ active }: { active: "projects" | "experience" }) {
  const { language } = useLanguage();
  return <nav data-web-primary-rail="public" aria-label={language === "zh" ? "公开内容" : "Public content"} style={{display:"flex",alignItems:"center",gap:18,flexWrap:"wrap"}}>
    {([{key:"projects",href:"/discover",label:language === "zh" ? "公开项目" : "Public projects"},{key:"experience",href:"/experience",label:language === "zh" ? "公开经验" : "Public experience"}] as const).map(item=>
      <Link key={item.key} href={item.href} aria-current={active===item.key?"page":undefined} style={{fontSize:17,fontWeight:active===item.key?650:400,color:active===item.key?"#315a2d":"#657461",textDecoration:"none",padding:"8px 0",borderBottom:active===item.key?"2px solid #719769":"2px solid transparent"}}>{item.label}</Link>
    )}
  </nav>;
}
