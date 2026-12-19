"use client";
import {
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { AppCardContext } from "@/components/ui/AppCardContext";
import UiIcon from "@/components/ui/UiIcon";
import styles from "./CardActions.module.css";

export default function CardActions({
  label,
  children,
  panelClassName,
}: {
  label: string;
  children: ReactNode;
  panelClassName?: "categoryAssignment";
}) {
  const app = useContext(AppCardContext);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    if (!open) return;
    const position = () => {
      const menu = panel.current;
      const anchor = button.current;
      if (!menu || !anchor) return;
      const box = anchor.getBoundingClientRect();
      const width = document.documentElement.clientWidth;
      const height = window.visualViewport?.height ?? window.innerHeight;
      if (box.bottom < 0 || box.top > height) {
        setOpen(false);
        return;
      }
      const above = box.top - 12;
      const below = height - box.bottom - 12;
      const up = below < menu.scrollHeight && above > below;
      menu.style.maxHeight = Math.max(0, up ? above : below) + "px";
      menu.style.top =
        (up ? box.top - 5 - menu.offsetHeight : box.bottom + 5) + "px";
      menu.style.left =
        Math.max(
          8,
          Math.min(box.right - menu.offsetWidth, width - menu.offsetWidth - 8),
        ) + "px";
    };
    position();
    window.addEventListener("scroll", position, true);
    window.addEventListener("resize", position);
    window.visualViewport?.addEventListener("resize", position);
    return () => {
      window.removeEventListener("scroll", position, true);
      window.removeEventListener("resize", position);
      window.visualViewport?.removeEventListener("resize", position);
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: Event) => {
      if (
        event.target instanceof Node &&
        !button.current?.contains(event.target) &&
        !panel.current?.contains(event.target)
      )
        setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return (
    <>
      <button
        type="button"
        ref={button}
        aria-label={label}
        aria-controls={open ? id : undefined}
        className={styles.trigger} data-app-more={app || undefined}
        aria-expanded={open}
        data-no-card-nav="true"
        onClick={(event) => {
          event.stopPropagation();
          setOpen((v) => !v);
          if (!open && event.detail === 0)
            requestAnimationFrame(() =>
              panel.current
                ?.querySelector<HTMLElement>("a,button:not(:disabled)")
                ?.focus(),
            );
        }}
      >
        <UiIcon name="more" size={app ? 16 : 20} />
      </button>
      {open &&
        createPortal(
          <div
            ref={panel}
            data-web-dropdown="actions-portal" data-app-actions={(app && !panelClassName) || undefined}
            data-web-category-assignment={panelClassName === "categoryAssignment" || undefined}
            id={id}
            role="group"
            aria-label={label}
            data-no-card-nav="true"
            className={`${styles.panel} ${panelClassName ? styles[panelClassName] : ""}`}
            onClick={(event) => {
              event.stopPropagation();
              if (
                event.target instanceof Element &&
                event.target.closest("a,button:not(:disabled)")
              )
                setOpen(false);
            }}
          >
            {children}
          </div>,
          document.body,
        )}
    </>
  );
}
