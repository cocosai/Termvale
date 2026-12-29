import type { ShortcutAction, ShortcutMap } from "../types/api";

const MODIFIER_KEYS = new Set([
  "Control",
  "Shift",
  "Alt",
  "Meta",
  "OS",
  "AltGraph",
]);

function normalizeKeyFromEvent(ev: KeyboardEvent): string | null {
  if (MODIFIER_KEYS.has(ev.key)) return null;

  // Use physical code for letters, digits, and punctuation shifted by Shift
  if (ev.code.startsWith("Key") && ev.code.length === 4) {
    return ev.code.slice(3).toUpperCase();
  }
  if (ev.code.startsWith("Digit") && ev.code.length === 6) {
    return ev.code.slice(5);
  }
  switch (ev.code) {
    case "Equal":
    case "NumpadAdd":
      return "=";
    case "Minus":
    case "NumpadSubtract":
      return "-";
    case "BracketLeft":
      return "[";
    case "BracketRight":
      return "]";
    case "Tab":
      return "Tab";
    case "Space":
      return "Space";
    case "Enter":
      return "Enter";
    case "Escape":
      return "Esc";
    case "Backspace":
      return "Backspace";
    default:
      break;
  }

  if (ev.key.length === 1) {
    return ev.key.toUpperCase();
  }
  return ev.key;
}

/**
 * Formats a browser KeyboardEvent into a canonical shortcut string,
 * e.g. "Ctrl+Shift+C", "Alt+V", "Ctrl+=". Returns null for bare modifiers.
 */
export function eventToShortcutString(ev: KeyboardEvent): string | null {
  const key = normalizeKeyFromEvent(ev);
  if (!key) return null;

  const parts: string[] = [];
  if (ev.ctrlKey) parts.push("Ctrl");
  if (ev.metaKey) parts.push("Meta");
  if (ev.altKey) parts.push("Alt");
  if (ev.shiftKey) parts.push("Shift");
  parts.push(key);
  return parts.join("+");
}

export function normalizeCombo(combo: string): string {
  const tokens = combo
    .split("+")
    .map((t) => t.trim())
    .filter(Boolean);
  const hasCtrl = tokens.some((t) => /^(ctrl|control)$/i.test(t));
  const hasAlt = tokens.some((t) => /^alt$/i.test(t));
  const hasShift = tokens.some((t) => /^shift$/i.test(t));
  const hasMeta = tokens.some((t) => /^(meta|cmd|super|win)$/i.test(t));
  const key = tokens.find(
    (t) => !/^(ctrl|control|alt|shift|meta|cmd|super|win)$/i.test(t),
  );
  if (!key) return "";

  const parts: string[] = [];
  if (hasCtrl) parts.push("Ctrl");
  if (hasMeta) parts.push("Meta");
  if (hasAlt) parts.push("Alt");
  if (hasShift) parts.push("Shift");
  parts.push(key.length === 1 ? key.toUpperCase() : key);
  return parts.join("+");
}

export function matchesShortcut(ev: KeyboardEvent, binding: string): boolean {
  if (!binding) return false;
  const pressed = eventToShortcutString(ev);
  if (!pressed) return false;
  return pressed === normalizeCombo(binding);
}

export function findMatchedAction(
  ev: KeyboardEvent,
  bindings: ShortcutMap,
): ShortcutAction | null {
  const pressed = eventToShortcutString(ev);
  if (!pressed) return null;
  for (const [action, combo] of Object.entries(bindings) as [
    ShortcutAction,
    string,
  ][]) {
    if (combo && normalizeCombo(combo) === pressed) {
      return action;
    }
  }
  return null;
}

export function findConflict(
  bindings: ShortcutMap,
  targetAction: ShortcutAction,
  candidateCombo: string,
): ShortcutAction | null {
  const norm = normalizeCombo(candidateCombo);
  if (!norm) return null;
  for (const [action, combo] of Object.entries(bindings) as [
    ShortcutAction,
    string,
  ][]) {
    if (action !== targetAction && normalizeCombo(combo) === norm) {
      return action;
    }
  }
  return null;
}

export function isBareCtrlC(ev: KeyboardEvent): boolean {
  return (
    ev.ctrlKey &&
    !ev.shiftKey &&
    !ev.altKey &&
    !ev.metaKey &&
    (ev.code === "KeyC" || ev.key.toLowerCase() === "c")
  );
}
