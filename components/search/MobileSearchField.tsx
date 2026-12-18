"use client";

import type { ChangeEvent } from "react";
import UiIcon from "@/components/ui/UiIcon";
import styles from "@/components/search/MobileSearchField.module.css";

export default function MobileSearchField({
  value,
  onChange,
  placeholder,
  ariaLabel,
  clearAriaLabel = ariaLabel,
  autoFocus = false,
  onClear,
  className,
  variant = "default",
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel: string;
  clearAriaLabel?: string;
  autoFocus?: boolean;
  onClear?: () => void;
  className?: string;
  variant?: "default" | "web" | "personal-space-web";
}) {
  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    onChange(event.target.value);
  }

  const fieldClassName = [
    styles.field,
    variant === "web" ? styles.webField : variant === "personal-space-web" ? styles.personalSpaceWebField : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <label className={fieldClassName}>
      <UiIcon name="search" size={16} strokeWidth={1.8} />
      <input
        type="text"
        value={value}
        onChange={handleChange}
        placeholder={placeholder}
        aria-label={ariaLabel}
        autoFocus={autoFocus}
        className={styles.input}
      />
      {value ? (
        <button
          type="button"
          onClick={() => (onClear ? onClear() : onChange(""))}
          aria-label={clearAriaLabel}
          className={styles.clear}
        >
          <UiIcon name="close" size={15} strokeWidth={1.8} />
        </button>
      ) : null}
    </label>
  );
}
