import { useEffect, useRef, useState } from "react";
import { useSessionStore } from "../../store/useSessionStore";
import { registerEscapeHandler } from "../../utils/overlayStack";

interface TabDrag {
  source: string;
  target: string;
  after: boolean;
}

export function useTabReorder() {
  const [drag, setDrag] = useState<TabDrag | null>(null);
  const cancel = useRef<(() => void) | null>(null);
  const suppressClick = useRef(false);
  useEffect(() => () => cancel.current?.(), []);

  function start(event: React.PointerEvent<HTMLDivElement>, key: string) {
    if (!event.isPrimary || event.button !== 0) return;
    suppressClick.current = false;
    if ((event.target as Element).closest("[data-close-tab]")) return;
    const tab = event.currentTarget;
    const strip = tab.parentElement!;
    if (strip.children.length < 2) return;
    const { pointerId, clientX: origin } = event;
    let x = origin;
    let target = key;
    let frame = 0;
    let dragging = false;

    function update() {
      const bounds = strip.getBoundingClientRect();
      const delta = x < bounds.left + 20 ? -10 : x > bounds.right - 20 ? 10 : 0;
      const prev = strip.scrollLeft;
      strip.scrollLeft += delta;
      if (strip.scrollLeft !== prev) frame = requestAnimationFrame(update);
      const tabs = Array.from(strip.children) as HTMLElement[];
      const index = tabs.findIndex((el) => el.getBoundingClientRect().right >= x);
      const destination = index < 0 ? tabs.length - 1 : index;
      const next = tabs[destination]?.dataset.tabKey ?? key;
      if (next !== target || !dragging) {
        target = next;
        setDrag({ source: key, target, after: destination > tabs.indexOf(tab) });
      }
    }

    function move(e: PointerEvent) {
      if (e.pointerId !== pointerId) return;
      x = e.clientX;
      if (!dragging && Math.abs(x - origin) < 5) return;
      if (!dragging) {
        tab.setPointerCapture(pointerId);
        suppressClick.current = true;
      }
      cancelAnimationFrame(frame);
      update();
      dragging = true;
    }

    function finish(e: PointerEvent) {
      if (e.pointerId !== pointerId) return;
      cleanup();
      if (dragging && e.type === "pointerup") {
        useSessionStore.getState().moveTab(key, target);
      }
    }

    function cleanup() {
      cancelAnimationFrame(frame);
      unregister();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      window.removeEventListener("blur", cleanup);
      if (tab.hasPointerCapture(pointerId)) tab.releasePointerCapture(pointerId);
      cancel.current = null;
      setDrag(null);
    }

    cancel.current?.();
    const unregister = registerEscapeHandler(cleanup);
    cancel.current = cleanup;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    window.addEventListener("blur", cleanup);
  }

  function blockDragClick(event: React.MouseEvent) {
    if (suppressClick.current && event.detail > 0) {
      event.stopPropagation();
      event.preventDefault();
      suppressClick.current = false;
    }
  }

  return { start, drag, blockDragClick };
}
