import { useCallback, useEffect, useRef, useState } from "react";
import type { FileEntry } from "../../types/api";
import { registerEscapeHandler } from "../../utils/overlayStack";

export const ROW_HEIGHT = 36;

// The coordinates are relative to the scrollable content, including unmounted rows.
export function rowRange(start: number, end: number, count: number) {
  const first = Math.max(0, Math.floor(Math.min(start, end) / ROW_HEIGHT));
  const last = Math.min(count - 1, Math.floor(Math.max(start, end) / ROW_HEIGHT));
  return { first, last };
}

interface SelectionBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function useFileSelection(entries: FileEntry[], disabled: boolean, directory: string, session?: string) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [box, setBox] = useState<SelectionBox | null>(null);
  const anchor = useRef<string | null>(null);
  const cancel = useRef<(() => void) | null>(null);
  const ignoreClick = useRef(false);

  const clear = useCallback(() => {
    anchor.current = null;
    setSelected(new Set());
  }, []);

  const selectAll = useCallback(() => {
    anchor.current = entries[0]?.path ?? null;
    setSelected(new Set(entries.map((entry) => entry.path)));
  }, [entries]);

  useEffect(() => {
    clear();
  }, [directory, session, clear]);

  useEffect(() => {
    setSelected((prev) => {
      if (!prev.size) return prev;
      const kept = entries.filter((entry) => prev.has(entry.path));
      return kept.length === prev.size ? prev : new Set(kept.map((entry) => entry.path));
    });
    return () => cancel.current?.();
  }, [entries, directory, session]);

  const select = useCallback((path: string, toggle: boolean, extend: boolean) => {
    const from = extend ? entries.findIndex((entry) => entry.path === anchor.current) : -1;
    if (from < 0) anchor.current = path;
    setSelected((prev) => {
      const next = toggle ? new Set(prev) : new Set<string>();
      if (from >= 0) {
        const to = entries.findIndex((entry) => entry.path === path);
        for (let i = Math.min(from, to); i <= Math.max(from, to); i++) next.add(entries[i].path);
      } else if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, [entries]);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || e.button !== 0) return;
    ignoreClick.current = false;
    const list = e.currentTarget;
    const target = e.target as HTMLElement;
    if (target.closest("button")) return;
    list.focus({ preventScroll: true });
    if (disabled || !entries.length || e.pointerType === "touch" || target.closest("[draggable=true]")) return;
    const rect = list.getBoundingClientRect();
    if (e.clientX >= rect.left + list.clientWidth) return;
    const { pointerId, clientX, clientY } = e;
    const originX = clientX - rect.left;
    const originY = clientY - rect.top + list.scrollTop;
    const additive = e.ctrlKey || e.metaKey || e.shiftKey;
    let x = clientX;
    let y = clientY;
    let active = false;
    let frame = 0;
    let prevFirst = -1;
    let prevLast = -1;

    function draw() {
      const bounds = list.getBoundingClientRect();
      const mouseX = Math.max(0, Math.min(list.clientWidth, x - bounds.left));
      const mouseY = Math.max(0, Math.min(list.clientHeight, y - bounds.top));
      const delta = mouseY < 24 ? mouseY - 24 : Math.max(0, mouseY - list.clientHeight + 24);
      const prevScroll = list.scrollTop;
      list.scrollTop += Math.round(delta * 0.65);
      if (prevScroll !== list.scrollTop) frame = requestAnimationFrame(draw);
      const endY = mouseY + list.scrollTop;
      setBox({
        top: Math.min(originY, endY),
        left: Math.min(originX, mouseX),
        width: Math.max(1, Math.abs(mouseX - originX)),
        height: Math.max(1, Math.abs(endY - originY)),
      });
      const { first, last } = rowRange(originY, endY, entries.length);
      if (prevFirst === first && prevLast === last) return;
      prevFirst = first;
      prevLast = last;
      const next = additive ? new Set(selected) : new Set<string>();
      for (let i = first; i <= last; i++) next.add(entries[i].path);
      setSelected(next);
    }

    function move(event: PointerEvent) {
      if (event.pointerId !== pointerId) return;
      x = event.clientX;
      y = event.clientY;
      if (!active) {
        if (Math.hypot(x - clientX, y - clientY) < 4) return;
        active = true;
        ignoreClick.current = true;
        list.setPointerCapture(pointerId);
      }
      cancelAnimationFrame(frame);
      draw();
    }

    function cleanup() {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      window.removeEventListener("blur", rollback);
      unregister();
      cancel.current = null;
      if (list.hasPointerCapture(pointerId)) list.releasePointerCapture(pointerId);
      setBox(null);
    }

    function rollback() {
      if (active) setSelected(selected);
      cleanup();
    }

    function finish(event: PointerEvent) {
      if (event.pointerId !== pointerId) return;
      if (event.type === "pointercancel") return rollback();
      if (active) anchor.current = entries[Math.floor(originY / ROW_HEIGHT)]?.path ?? null;
      cleanup();
    }

    cancel.current?.();
    const unregister = registerEscapeHandler(rollback);
    cancel.current = rollback;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    window.addEventListener("blur", rollback);
  }

  function onClick(e: React.MouseEvent<HTMLDivElement>) {
    if (disabled || ignoreClick.current || (e.target as Element).closest("button")) return;
    const row = (e.target as Element).closest<HTMLElement>("[data-file-row]");
    if (row?.dataset.fileRow) select(row.dataset.fileRow, e.ctrlKey || e.metaKey, e.shiftKey);
    else clear();
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (disabled) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
      e.preventDefault();
      e.stopPropagation();
      setSelected(new Set(entries.map((entry) => entry.path)));
    } else if (e.key === "Escape") {
      clear();
    }
  }

  return { selected, select, selectAll, box, clear, listEvents: { onPointerDown, onClick, onKeyDown } };
}
