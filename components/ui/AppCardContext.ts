"use client";
import { createContext } from "react";

export const AppCardContext = createContext(false);

export function compactCategory(label: string) {
  return label === "农法设施" ? "农设" : label === "虫鱼生态" ? "虫鱼" : label;
}

export function appCardDate(text: string) {
  const year = new Date().getFullYear();
  return text.startsWith(year + "/") ? text.slice(5) : text;
}
