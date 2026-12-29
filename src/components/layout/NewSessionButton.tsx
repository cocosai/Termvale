import React, { useId, useLayoutEffect, useRef } from "react";
import { Plus, Server, Zap } from "lucide-react";
import { getDictionary } from "../../i18n";
import { useAppStore } from "../../store/useAppStore";
import { registerEscapeHandler } from "../../utils/overlayStack";
import { SavedHostList } from "./SavedHostList";

export const NewSessionButton: React.FC = () => {
  const t = getDictionary(useAppStore((s) => s.settings.locale));
  const shortcut = useAppStore((s) => s.settings.shortcuts.bindings.newTab);
  const open = useAppStore((s) => s.sessionPickerOpen);
  const setOpen = useAppStore((s) => s.setSessionPickerOpen);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useLayoutEffect(() => {
    const button = trigger.current;
    const menu = panel.current;
    const header = button?.closest("header");
    if (!open || !button || !menu || !header) return;
    const previous = document.activeElement;
    const place = () => {
      const x =
        button.getBoundingClientRect().left -
        header.getBoundingClientRect().left;
      menu.style.left = `${Math.max(8, Math.min(x, header.clientWidth - menu.offsetWidth - 8))}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(header);
    observer.observe(menu);
    menu.querySelector("input")?.focus({ preventScroll: true });
    const dismiss = (event: Event) => {
      const target = event.target as Node;
      if (!button.contains(target) && !menu.contains(target)) setOpen(false);
    };
    const unregister = registerEscapeHandler(() => {
      setOpen(false);
      const back =
        previous instanceof HTMLElement &&
        previous.isConnected &&
        previous !== document.body
          ? previous
          : button;
      back.focus({ preventScroll: true });
    });
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("focusin", dismiss, true);
    return () => {
      observer.disconnect();
      unregister();
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("focusin", dismiss, true);
    };
  }, [open, setOpen]);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen(!open)}
        className="no-drag btn-ghost size-8 p-0 rounded-lg shrink-0 aria-expanded:bg-[var(--accent-soft)] aria-expanded:text-[var(--accent)]"
        title={
          shortcut ? `${t.titlebar.newTab} (${shortcut})` : t.titlebar.newTab
        }
        aria-label={t.titlebar.newTab}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
      >
        <Plus size={16} />
      </button>
      {open && (
        <div
          ref={panel}
          id={panelId}
          role="dialog"
          aria-label={t.titlebar.newTab}
          className="no-drag absolute top-full liquid-popover flex flex-col w-[min(360px,calc(100%-16px))] max-h-[min(470px,calc(100dvh-var(--stage-top)-var(--stage-bottom)-64px))]"
        >
          <SavedHostList variant="picker" />
          <div className="shrink-0 flex items-center justify-between gap-1 p-2 border-t border-[var(--border-subtle)]">
            <button
              type="button"
              className="btn-ghost text-xs py-2 px-2"
              onClick={() => {
                setOpen(false);
                useAppStore.getState().focusVault("hosts");
              }}
            >
              <Server size={14} />
              {t.hosts.title}
            </button>
            <button
              type="button"
              className="btn-subtle text-xs py-2 px-2"
              onClick={() => {
                setOpen(false);
                useAppStore.getState().setQuickConnectOpen(true);
              }}
            >
              <Zap size={14} />
              {t.titlebar.quickConnect}
            </button>
          </div>
        </div>
      )}
    </>
  );
};
