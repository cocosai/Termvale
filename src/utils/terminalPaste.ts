/**
 * Formats clipboard text for terminal PTY input:
 * - Normalizes Windows CRLF and Unix LF line endings to CR (`\r`).
 * - When bracketed paste is enabled for the receiving shell,
 *   strips embedded `\x1b[200~` / `\x1b[201~` markers before wrapping in bracketed paste
 *   delimiters to prevent bracketed-paste escape/command injection.
 */
export function formatTerminalPastePayload(
  rawText: string,
  bracketed: boolean,
): string {
  if (!rawText) return "";
  const normalized = rawText.replace(/\r\n/g, "\r").replace(/\n/g, "\r");
  if (!bracketed) {
    return normalized;
  }
  const safeText = normalized.replace(/\x1b\[20[01]~/g, "");
  return `\x1b[200~${safeText}\x1b[201~`;
}

export type TerminalInput =
  | Uint8Array
  | {
      text: string;
      // Undefined means a regular clipboard paste. False must never submit a command.
      autoEnter?: boolean;
    };

const encoder = new TextEncoder();

export function inputBytes(
  input: TerminalInput,
  bracketed: boolean,
  broadcast = false,
): Uint8Array | null {
  if (input instanceof Uint8Array) return input;
  if (input.autoEnter === undefined) {
    if (broadcast && !bracketed && /[\r\n]/.test(input.text)) return null;
    return encoder.encode(formatTerminalPastePayload(input.text, bracketed));
  }
  const command = input.text.replace(/[\r\n]+$/, "");
  if (
    !input.autoEnter &&
    ((!bracketed && /[\r\n]/.test(command)) ||
      /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(command))
  )
    return null;
  const text = formatTerminalPastePayload(
    command,
    bracketed && !input.autoEnter,
  );
  return encoder.encode(input.autoEnter ? `${text}\r` : text);
}
