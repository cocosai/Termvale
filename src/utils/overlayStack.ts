/**
 * LIFO overlay stack coordinator so pressing Escape closes ONLY the topmost
 * modal, confirm dialog, or dropdown popover instead of closing nested parents simultaneously.
 */
type CloseHandler = () => void;

const stack: CloseHandler[] = [];
let attached = false;

function onGlobalKeyDown(ev: KeyboardEvent): void {
  if (
    ev.key !== "Escape" ||
    ev.ctrlKey ||
    ev.altKey ||
    ev.metaKey ||
    ev.shiftKey ||
    stack.length === 0
  ) {
    return;
  }
  const top = stack[stack.length - 1];
  if (top) {
    ev.preventDefault();
    ev.stopPropagation();
    top();
  }
}

export function hasActiveOverlay(): boolean {
  return stack.length > 0;
}

export function registerEscapeHandler(handler: CloseHandler): () => void {
  if (typeof window !== "undefined" && !attached) {
    window.addEventListener("keydown", onGlobalKeyDown, true);
    attached = true;
  }
  stack.push(handler);
  return () => {
    const idx = stack.lastIndexOf(handler);
    if (idx !== -1) stack.splice(idx, 1);
  };
}
