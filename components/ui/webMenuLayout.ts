// Keep the existing controls, handlers and keyboard behavior. Only lift open
// custom menus above clipping containers, with room for the site's fixed bars.
export function installWebMenus() {
  const selector = "[data-ls-dropdown],[data-web-dropdown]";
  const open = new Map<HTMLElement, HTMLElement>();
  function position() {
    if (!open.size) return;
    const vv = window.visualViewport;
    const x = vv?.offsetLeft ?? 0, y = vv?.offsetTop ?? 0;
    const right = x + (vv?.width ?? innerWidth) - 8;
    let top = y + 8, bottom = y + (vv?.height ?? innerHeight) - 8;
    document.querySelectorAll(".desktop-navigation,.site-nav,.ls-sticky-workspace-controls,[data-web-sticky-collection],header").forEach(n => {
      const rect = n.getBoundingClientRect();
      if (["sticky","fixed"].includes(getComputedStyle(n).position) && rect.height && rect.top < y+100)
        top = Math.max(top,rect.bottom+5);
    });
    document.querySelectorAll("[data-mobile-bottom-nav=true], [data-mobile-bottom-nav=true] > *").forEach(n=>{
      const r=n.getBoundingClientRect();
      if(r.height) bottom=Math.min(bottom,r.top-5);
    });
    open.forEach((anchor,panel)=>{
      if (!anchor.isConnected || !panel.isConnected || panel.closest("details:not([open])")) {
        open.delete(panel);
        if (panel.popover && panel.matches(":popover-open")) panel.hidePopover();
        return;
      }
      const a=anchor.getBoundingClientRect();
      const below=bottom-a.bottom-5, above=a.top-top-5;
      // A desktop category menu may use the whole visible area rather than the
      // short strip beside its trigger; only an overlong list needs a vertical scrollbar.
      const fullCategory = matchMedia("(min-width: 760px)").matches && panel.matches('[data-web-category-assignment="true"],[data-ls-dropdown="classification"],[data-web-dropdown="taxonomy"]');
      const height=Math.max(0,Math.min(panel.scrollHeight+2,fullCategory ? bottom-top : Math.max(above,below),bottom-top));
      const down=below>=height || below>=above;
      const left=Math.max(x+8,Math.min(a.left,right-panel.offsetWidth));
      const nextTop=Math.max(top, Math.min(bottom-height,down?a.bottom+5:a.top-5-height));
      panel.style.setProperty("--menu-x",left+"px");
      panel.style.setProperty("--menu-y",nextTop+"px");
      panel.style.setProperty("--menu-limit",height+"px");
    });
  }
  function mount(panel:HTMLElement) {
    if (!panel.isConnected || open.has(panel) || panel.closest("details:not([open])")) return;
    let anchor = panel.previousElementSibling;
    if (panel.dataset.webDropdown === "actions-portal")
      anchor = Array.from(document.querySelectorAll("[aria-controls]")).find(n=>n.getAttribute("aria-controls")===panel.id) ?? null;
    else if(panel.dataset.webDropdown==="taxonomy") anchor=document.querySelector('[aria-haspopup=dialog][aria-expanded=true]');
    else if(panel.parentElement===document.body || panel.dataset.lsDropdown==="archive")
      anchor=document.querySelector('[aria-haspopup=menu][aria-expanded=true]');
    if (!(anchor instanceof HTMLElement)) return;
    open.set(panel,anchor);
    if (typeof panel.showPopover === "function") {
      panel.popover="manual";
      panel.showPopover();
    }
  }
  function toggle(e:Event){
    if (!(e.target instanceof HTMLDetailsElement)) return;
    e.target.querySelectorAll<HTMLElement>(":scope > [data-ls-dropdown]").forEach(mount);
    position();
  }
  const observer=new MutationObserver(changes=>{
    for(const change of changes) for(const node of change.addedNodes){
      if(!(node instanceof HTMLElement)) continue;
      if(node.matches(selector)) mount(node);
      node.querySelectorAll<HTMLElement>(selector).forEach(mount);
    }
    position();
  });
  observer.observe(document.body,{subtree:true,childList:true});
  document.addEventListener("toggle",toggle,true);
  window.addEventListener("scroll",position,true);
  window.addEventListener("resize",position);
  window.visualViewport?.addEventListener("resize",position);
  return ()=>{
    observer.disconnect();
    document.removeEventListener("toggle",toggle,true);
    window.removeEventListener("scroll",position,true);
    window.removeEventListener("resize",position);
    window.visualViewport?.removeEventListener("resize",position);
  };
}
