import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Clipboard, Scissors, type LucideIcon } from "lucide-react";
import { getDictionary } from "../../i18n";
import { clipboardBridge, isMobilePlatform } from "../../services/bridge";
import { useAppStore } from "../../store/useAppStore";
import { registerEscapeHandler } from "../../utils/overlayStack";

export interface ContextMenuItem {
  label?: string;
  icon?: LucideIcon;
  shortcut?: string;
  disabled?: boolean;
  separator?: boolean;
  onSelect?: () => void;
}

interface ContextMenuState {
  x: number;
  y: number;
  items: ContextMenuItem[];
  label: string;
}

interface ContextMenuApi {
  show: (event: React.MouseEvent | MouseEvent, items: ContextMenuItem[], label?: string) => void;
  close: () => void;
}

const ContextMenuContext = createContext<ContextMenuApi | null>(null);

export function useContextMenu(): ContextMenuApi {
  const value = useContext(ContextMenuContext);
  if (!value) throw new Error("useContextMenu must be used within ContextMenuProvider");
  return value;
}

function ContextMenuSurface({
  state,
  close,
}: {
  state: ContextMenuState;
  close: () => void;
}) {
  const surface = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ x: state.x, y: state.y });

  useLayoutEffect(() => {
    const menu = surface.current;
    if (!menu) return;
    const margin = 8;
    setPosition({
      x: Math.max(margin, Math.min(state.x, window.innerWidth - menu.offsetWidth - margin)),
      y: Math.max(margin, Math.min(state.y, window.innerHeight - menu.offsetHeight - margin)),
    });
    menu.querySelector<HTMLButtonElement>("[role=menuitem]:not(:disabled)")?.focus();
  }, [state]);

  useEffect(() => {
    const unregister = registerEscapeHandler(close);
    const dismiss = (event: PointerEvent) => {
      if (!surface.current?.contains(event.target as Node)) close();
    };
    const dismissOnBlur = () => close();
    document.addEventListener("pointerdown", dismiss, true);
    window.addEventListener("blur", dismissOnBlur);
    return () => {
      unregister();
      document.removeEventListener("pointerdown", dismiss, true);
      window.removeEventListener("blur", dismissOnBlur);
    };
  }, [close]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=menuitem]:not(:disabled)"),
    );
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    let next = current;
    if (event.key === "ArrowDown") next = (current + 1 + items.length) % items.length;
    else if (event.key === "ArrowUp") next = (current - 1 + items.length) % items.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = items.length - 1;
    else return;
    event.preventDefault();
    items[next]?.focus();
  };

  return createPortal(
    <div
      ref={surface}
      role="menu"
      aria-label={state.label}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={handleKeyDown}
      className="aether-context-menu liquid-popover fixed z-[100] min-w-[208px] max-w-[min(280px,calc(100vw-16px))] p-1.5 outline-none"
      style={{ left: position.x, top: position.y }}
    >
      {state.items.map((item, index) => {
        if (item.separator) {
          return <div key={`separator-${index}`} role="separator" className="my-1 h-px bg-[var(--border-subtle)]" />;
        }
        const Icon = item.icon;
        return (
          <button
            key={`${item.label}-${index}`}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onClick={() => {
              close();
              item.onSelect?.();
            }}
            className="flex w-full items-center gap-2.5 rounded-[6px] px-2.5 py-2 text-left text-[12.5px] text-[var(--text-primary)] outline-none transition-colors hover:bg-[var(--bg-surface-hover)] focus-visible:bg-[var(--accent-soft)] disabled:cursor-default disabled:opacity-40"
          >
            {Icon ? <Icon size={14} className="shrink-0 text-[var(--text-secondary)]" aria-hidden="true" /> : <span className="size-[14px] shrink-0" />}
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.shortcut && <span className="shrink-0 text-[10px] text-[var(--text-muted)]">{item.shortcut}</span>}
          </button>
        );
      })}
    </div>,
    document.body,
  );
}

export function ContextMenuProvider({ children }: { children: React.ReactNode }) {
  const locale = useAppStore((s) => s.settings.locale);
  const t = getDictionary(locale);
  const [state, setState] = useState<ContextMenuState | null>(null);
  const close = useCallback(() => setState(null), []);
  const show = useCallback((event: React.MouseEvent | MouseEvent, items: ContextMenuItem[], label = "Quick actions") => {
    event.preventDefault();
    event.stopPropagation();
    if (!items.some((item) => !item.separator)) return;
    const normalized = items.filter((item, index) =>
      !item.separator || (index > 0 && index < items.length - 1 && !items[index - 1].separator && !items[index + 1].separator),
    );
    setState({ x: event.clientX, y: event.clientY, items: normalized, label });
  }, []);

  useEffect(() => {
    const preventBrowserMenu = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      const isNativeTextTarget = Boolean(
        target.closest("input, textarea, select, .selectable"),
      );
      const isTerminalTarget = Boolean(
        target.closest(".xterm, .xterm-helper-textarea"),
      );

      // On mobile, preserve native OS edit/selection menus inside inputs and terminal,
      // and suppress generic WebView long-press menus on non-actionable UI chrome.
      if (isMobilePlatform()) {
        if (isNativeTextTarget || isTerminalTarget) return;
        event.preventDefault();
        return;
      }

      event.preventDefault();
      if (target.closest(".xterm-helper-textarea")) return;
      const input = target.closest("input, textarea") as HTMLInputElement | HTMLTextAreaElement | null;
      if (!input || input.disabled || !["text", "search", "url", "tel", "email", "password"].includes(input.type) && !(input instanceof HTMLTextAreaElement)) return;

      const isPassword = input instanceof HTMLInputElement && input.type === "password";
      const start = input.selectionStart ?? 0;
      const end = input.selectionEnd ?? start;
      const selected = input.value.slice(start, end);
      const replaceSelection = (text: string, inputType: string) => {
        input.focus({ preventScroll: true });
        try {
          input.setRangeText(text, start, end, "end");
        } catch {
          const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set;
          setter?.call(input, input.value.slice(0, start) + text + input.value.slice(end));
        }
        input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType, data: text || null }));
      };

      const items: ContextMenuItem[] = [];
      if (selected && !isPassword) {
        items.push({ label: t.common.copy, icon: Clipboard, shortcut: "Ctrl+C", onSelect: () => void clipboardBridge.writeText(selected).catch((error) => useAppStore.getState().pushToast("error", String(error))) });
        if (!input.readOnly) {
          items.push({ label: t.contextMenu.cut, icon: Scissors, shortcut: "Ctrl+X", onSelect: async () => {
            try {
              await clipboardBridge.writeText(selected);
              replaceSelection("", "deleteByCut");
            } catch (error) {
              useAppStore.getState().pushToast("error", String(error));
            }
          } });
        }
      }
      if (!input.readOnly) {
        items.push({ label: t.contextMenu.paste, icon: Clipboard, shortcut: "Ctrl+V", onSelect: async () => {
          try {
            replaceSelection(await clipboardBridge.readText(), "insertFromPaste");
          } catch (error) {
            useAppStore.getState().pushToast("error", String(error));
          }
        } });
      }
      if (!isPassword) {
        items.push({ label: t.contextMenu.selectAll, shortcut: "Ctrl+A", onSelect: () => { input.focus(); input.select(); } });
      }
      show(event, items, t.contextMenu.actions);
    };
    document.addEventListener("contextmenu", preventBrowserMenu, true);
    return () => document.removeEventListener("contextmenu", preventBrowserMenu, true);
  }, [show, t]);

  const api = useRef<ContextMenuApi>({ show, close });
  api.current = { show, close };

  return (
    <ContextMenuContext.Provider value={api.current}>
      {children}
      {state && <ContextMenuSurface state={state} close={close} />}
    </ContextMenuContext.Provider>
  );
}
