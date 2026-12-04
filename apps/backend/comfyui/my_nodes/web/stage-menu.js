let active = null;

const STYLES = `
.ms-popover{position:fixed;z-index:1000;display:flex;flex-direction:column;gap:4px;
  box-sizing:border-box;margin:0;padding:6px;border-radius:8px;
  background:var(--my-pop-bg,#16191f);color:var(--my-accent-soft,#e2e8f2);
  border:1px solid var(--my-border,#46515e);box-shadow:0 8px 24px #0006;
  font-weight:400;font-size:var(--my-fs-secondary,12px);font-family:inherit;
  max-width:calc(100vw - 16px);max-height:calc(100vh - 16px);overflow:auto;}
.ms-popover .ms-popover-item{box-sizing:border-box;display:flex;align-items:center;
  justify-content:flex-start;flex:0 0 auto;min-height:30px;height:auto;
  padding:6px 10px;border:1px solid transparent;border-radius:6px;
  font-weight:600;font-size:var(--my-fs-secondary,12px);font-family:inherit;
  line-height:1.4;white-space:normal;overflow-wrap:anywhere;text-align:left;
  color:inherit;background:transparent;cursor:pointer;}
.ms-popover .ms-popover-item:hover,.ms-popover .ms-popover-item:focus-visible{
  background:var(--my-hover-2,#ffffff14);outline:1px solid var(--my-border,#46515e);}
.ms-popover .ms-btn--paid{color:#e6b054;}
.ms-popover .ms-popover-item:disabled{opacity:.4;cursor:default;pointer-events:none;}
.ms-popover [aria-checked="true"]::before{content:"✓";margin-right:8px;}
.ms-popover [aria-checked="false"]::before{content:"";width:1em;margin-right:8px;}
`;

function placePopover() {
  if (!active) return;
  const anchorRect = active.anchor.getBoundingClientRect();
  const rect = active.menu.getBoundingClientRect();
  const left = Math.max(8, Math.min(anchorRect.left, window.innerWidth - rect.width - 8));
  const below = anchorRect.bottom + 4;
  const top = below + rect.height <= window.innerHeight - 8
    ? below : Math.max(8, anchorRect.top - rect.height - 4);
  active.menu.style.left = `${left}px`;
  active.menu.style.top = `${top}px`;
}

function renderItems(items) {
  const state = active;
  state.menu.replaceChildren();
  for (const item of items) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `ms-btn ms-popover-item${item.action.paid ? " ms-btn--paid" : ""}`;
    button.dataset.kind = item.action.kind;
    button.dataset.note = item.note || "";
    button.dataset.label = item.text;
    button.textContent = item.text;
    button.title = item.action.title || item.text;
    button.disabled = item.disabled;
    button.__myOriginNode = state.node;
    button.setAttribute("role", item.checked === undefined ? "menuitem" : "menuitemcheckbox");
    if (item.checked !== undefined) button.setAttribute("aria-checked", String(item.checked));
    button.addEventListener("click", () => {
      if (button.disabled) return;
      closeStagePopover();
      state.onActivate(button);
    });
    state.menu.append(button);
  }
  placePopover();
}

function onPointerDown(event) {
  if (!active || active.menu.contains(event.target) || active.anchor.contains(event.target)) return;
  closeStagePopover();
}

function onKeyDown(event) {
  if (event.key !== "Escape" || !active) return;
  const anchor = active.anchor;
  event.preventDefault();
  closeStagePopover();
  anchor.focus();
}

export function openStagePopover({ anchor, kind, items, onActivate }) {
  if (active?.anchor === anchor) {
    closeStagePopover();
    return;
  }
  closeStagePopover();
  if (!anchor.isConnected || !items.length) return;
  if (!document.getElementById("my-stage-popover-style")) {
    const style = document.createElement("style");
    style.id = "my-stage-popover-style";
    style.textContent = STYLES;
    document.head.append(style);
  }
  const menu = document.createElement("div");
  menu.className = "ms-more-menu ms-popover";
  menu.setAttribute("role", "menu");
  menu.setAttribute("data-my-ui", "1");
  const panel = anchor.closest(".my-stage-body");
  active = {
    anchor, kind, menu, onActivate,
    group: anchor.dataset.tierGroup,
    node: anchor.__myOriginNode || panel?.__myStageMenu?.node,
  };
  anchor.setAttribute("aria-haspopup", "menu");
  anchor.setAttribute("aria-expanded", "true");
  document.body.append(menu);
  renderItems(items);
  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("wheel", closeStagePopover, true);
  window.addEventListener("resize", closeStagePopover);
}

export function closeStagePopover() {
  if (!active) return;
  active.anchor.setAttribute("aria-expanded", "false");
  active.menu.remove();
  active = null;
  document.removeEventListener("pointerdown", onPointerDown, true);
  document.removeEventListener("keydown", onKeyDown, true);
  window.removeEventListener("wheel", closeStagePopover, true);
  window.removeEventListener("resize", closeStagePopover);
}

export function syncStagePopover(node) {
  if (!active || active.node !== node) return;
  const panel = node.__myDomBody?.el;
  const anchor = active.kind === "more" ? panel?.querySelector('[data-more="1"]')
    : Array.from(panel?.querySelectorAll("[data-tier-group]") || [])
      .find((button) => button.dataset.tierGroup === active.group);
  const binding = panel?.__myStageMenu;
  if (!anchor?.isConnected || !binding) {
    closeStagePopover();
    return;
  }
  const items = binding.getItems(active.kind, anchor);
  if (!items.length) {
    closeStagePopover();
    return;
  }
  active.anchor.setAttribute("aria-expanded", "false");
  active.anchor = anchor;
  active.onActivate = binding.activate;
  anchor.setAttribute("aria-haspopup", "menu");
  anchor.setAttribute("aria-expanded", "true");
  renderItems(items);
}
