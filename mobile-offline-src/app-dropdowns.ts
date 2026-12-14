// Only installed by the Android entry point. Keep existing menu handlers and form controls.
const selector = "[data-ls-dropdown]";
const anchors = new Map<HTMLElement, HTMLElement>();

function place(panel: HTMLElement, trigger: HTMLElement) {
  const rect = trigger.getBoundingClientRect();
  const viewport = window.visualViewport;
  let top = (viewport?.offsetTop ?? 0) + 7;
  let bottom = top + (viewport?.height ?? innerHeight) - 14;
  const left = (viewport?.offsetLeft ?? 0) + 7;
  const right = left + (viewport?.width ?? innerWidth) - 14;
  document.querySelectorAll(".ls-sticky-workspace-controls,[data-android-sticky-project-chrome=true],header").forEach(node => {
    if (["fixed","sticky"].includes(getComputedStyle(node).position)) {
      const box = node.getBoundingClientRect();
      if (box.height && box.top < top + 70) top = Math.max(top, box.bottom + 5);
    }
  });
  document.querySelectorAll("[data-mobile-bottom-nav=true], [data-mobile-bottom-nav=true] > *").forEach(node => {
    const box = node.getBoundingClientRect();
    if (box.height) bottom = Math.min(bottom, box.top - 7);
  });
  const width = Math.min(right - left, panel.offsetWidth);
  const height = Math.min(panel.scrollHeight + 2, 300, Math.max(0, bottom - top));
  const down = bottom - rect.bottom - 5;
  const up = rect.top - top - 5;
  const y = down >= height || down >= up ? rect.bottom + 5 : rect.top - height - 5;
  panel.style.setProperty("--ls-x", Math.max(left, Math.min(right - width, rect.right - width)) + "px");
  panel.style.setProperty("--ls-y", Math.max(top, Math.min(bottom - height, y)) + "px");
  panel.style.setProperty("--ls-limit", height + "px");
}

export function installAppDropdowns() {
  const resize = new ResizeObserver(() => reposition());
  function reposition() {
    anchors.forEach((trigger, panel) => {
      if (!trigger.isConnected || !panel.isConnected || panel.closest("details:not([open])")) {
        resize.unobserve(panel);
        anchors.delete(panel);
        if (panel.popover && panel.matches(":popover-open")) panel.hidePopover();
        if (panel.dataset.lsDropdown === "select") panel.remove();
      } else place(panel, trigger);
    });
  }
  function attach(panel: HTMLElement, trigger?: HTMLElement) {
    if (anchors.has(panel) || panel.closest("details:not([open])")) return;
    const portal = panel.parentElement === document.body || panel.dataset.lsDropdown === "archive";
    const anchor = trigger ?? (portal ? document.querySelector('[aria-haspopup="menu"][aria-expanded="true"]')
      : panel.previousElementSibling);
    if (!(anchor instanceof HTMLElement)) return;
    anchors.set(panel, anchor);
    if (typeof panel.showPopover === "function" && !panel.querySelector('[role="dialog"]')) {
      panel.popover = "manual";
      panel.showPopover();
    }
    place(panel, anchor);
    resize.observe(panel);
  }
  new MutationObserver(changes => {
    if (anchors.size) reposition();
    for (const change of changes) {
      for (const node of change.addedNodes) {
        if (!(node instanceof HTMLElement) || !node.isConnected) continue;
        if (node.matches(selector)) attach(node);
        node.querySelectorAll<HTMLElement>(selector).forEach(child => attach(child));
      }
    }
  }).observe(document.body, {childList:true, subtree:true});
  document.addEventListener("toggle", e => {
    const details = e.target;
    if (!(details instanceof HTMLDetailsElement)) return;
    const panel = details.querySelector<HTMLElement>(":scope > [data-ls-dropdown]");
    if (details.open && panel) attach(panel);
    else reposition();
  }, true);
  window.addEventListener("resize", reposition);
  window.addEventListener("scroll", reposition, true);
  window.visualViewport?.addEventListener("resize", reposition);
  window.visualViewport?.addEventListener("scroll", reposition);

  // Keep the native select as the form value, keyboard and accessibility control.
  let picker: HTMLElement | undefined;
  function close() {
    picker?.remove();
    picker = undefined;
  }
  document.addEventListener("pointerdown", e => {
    if (!(e.target instanceof Element) || picker?.contains(e.target)) return;
    close();
    document.querySelectorAll("details[open] > [data-ls-dropdown=region]").forEach(el => {
      if (!el.parentElement?.contains(e.target as Node)) el.parentElement?.removeAttribute("open");
    });
  }, true);
  document.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
  document.addEventListener("mousedown", event => {
    const select = event.target;
    if (!(select instanceof HTMLSelectElement) || select.matches(":disabled") || event.defaultPrevented ||
        select.multiple || select.size > 1 || event.button !== 0 || !select.options.length) return;
    if (![...select.options].some(opt => !opt.hidden) || select.querySelector("optgroup")) return;
    event.preventDefault();
    close();
    const panel = document.createElement("div");
    picker = panel;
    panel.dataset.lsDropdown = "select";
    panel.setAttribute("role","listbox");
    panel.style.fontSize = getComputedStyle(select).fontSize;
    for (const option of select.options) {
      if (option.hidden) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = option.label;
      button.disabled = option.matches(":disabled");
      button.setAttribute("role","option");
      button.setAttribute("aria-selected", String(option.selected));
      button.onclick = () => {
        close();
        if (!select.isConnected || select.matches(":disabled") || option.matches(":disabled") ||
            !select.contains(option) || option.selected) return;
        select.selectedIndex = option.index;
        select.dispatchEvent(new Event("input",{bubbles:true}));
        select.dispatchEvent(new Event("change",{bubbles:true}));
      };
      panel.append(button);
    }
    document.body.append(panel);
    attach(panel, select);
    const active = panel.querySelector<HTMLElement>("[aria-selected=true]");
    if (active) panel.scrollTop = active.offsetTop - panel.clientHeight / 2;
  }, true);
}
