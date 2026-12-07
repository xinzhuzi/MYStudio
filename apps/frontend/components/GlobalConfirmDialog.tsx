import { useEffect } from "react";
import { ConfirmDialog } from "./ui/confirm-dialog";
import { useConfirmDialogStore } from "@/stores/app/confirm-dialog-store";
import { useMediaPanelStore } from "@/stores/navigation/media-panel-store";
import { useProjectStore } from "@/stores/project/project-store";

let activeConfirmHost: symbol | null = null;
let pendingFocusReturn: ReturnType<typeof captureFocusReturn> = null;

function getMenuTrigger(origin: HTMLElement) {
  let menu = origin.closest('[role="menu"]');
  while (menu?.id) {
    const label = menu.getAttribute("aria-labelledby");
    const trigger = label ? document.getElementById(label) : null;
    if (!trigger || trigger.getAttribute("aria-controls") !== menu.id ||
        trigger.getAttribute("aria-haspopup") !== "menu") return null;
    // A submenu trigger is an item in its parent menu, which also closes on selection.
    if (trigger.getAttribute("role") !== "menuitem") return trigger;
    menu = trigger.closest('[role="menu"]');
  }
  return null;
}

function captureFocusReturn(closingDialog?: EventTarget | null) {
  const origin = document.activeElement;
  if (!(origin instanceof HTMLElement) || origin === document.body || !origin.isConnected ||
      (closingDialog instanceof Node && closingDialog.contains(origin))) return null;
  const menuTrigger = getMenuTrigger(origin);
  const { activeTab, inProject, activeEpisodeScopeKey } = useMediaPanelStore.getState();
  const { activeProjectId } = useProjectStore.getState();

  return {
    dialog: null as EventTarget | null,
    restore() {
      if (document.activeElement !== document.body) return;

      const route = useMediaPanelStore.getState();
      if (route.activeTab !== activeTab || route.inProject !== inProject ||
          route.activeEpisodeScopeKey !== activeEpisodeScopeKey ||
          useProjectStore.getState().activeProjectId !== activeProjectId) return;

      const target = [origin, menuTrigger].find((element) => element?.isConnected &&
        !element.matches(":disabled") &&
        !element.closest('[hidden], [inert], [aria-hidden="true"], [aria-disabled="true"], [role="menu"][data-state="closed"]'));
      target?.focus({ preventScroll: true });
    },
  };
}

export function GlobalConfirmDialog() {
  const current = useConfirmDialogStore((state) => state.current);
  useEffect(() => {
    const host = Symbol("confirm-dialog-host");
    activeConfirmHost = host;
    const unsubscribe = useConfirmDialogStore.subscribe((state, previous) => {
      if (!previous.current && state.current) {
        // A result handler may focus a new trigger before opening the next dialog.
        pendingFocusReturn = captureFocusReturn(pendingFocusReturn?.dialog) ?? pendingFocusReturn;
      }
      if (!state.current && pendingFocusReturn?.dialog === null) pendingFocusReturn = null;
    });
    return () => {
      unsubscribe();
      // A StrictMode probe or replacement host takes ownership before this runs.
      queueMicrotask(() => {
        if (activeConfirmHost !== host) return;
        activeConfirmHost = null;
        pendingFocusReturn = null;
        useConfirmDialogStore.getState().cancelAll();
      });
    };
  }, []);

  if (!current) return null;
  const answer = (ok: boolean) => useConfirmDialogStore.getState().answer(current.id, ok);
  return (
    <ConfirmDialog
      key={current.id}
      {...current}
      open
      onOpenChange={(open) => { if (!open) answer(false); }}
      onConfirm={() => answer(true)}
      onOpenAutoFocus={(event) => {
        pendingFocusReturn ??= captureFocusReturn();
        if (pendingFocusReturn) pendingFocusReturn.dialog = event.target;
      }}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        // Radix defers this callback until result handlers can queue another request.
        const focusReturn = pendingFocusReturn;
        if (!focusReturn || focusReturn.dialog !== event.target || useConfirmDialogStore.getState().current) return;
        pendingFocusReturn = null;
        focusReturn.restore();
      }}
    />
  );
}
