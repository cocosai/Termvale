import { afterEach, describe, expect, it, vi } from "vitest";
import { clipboardBridge } from "../../services/bridge";

function installMockWindow(androidHost?: Record<string, unknown>) {
  const target = new EventTarget();
  const mockWindow = {
    TermvaleAndroid: androidHost,
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
  };
  vi.stubGlobal("window", mockWindow);
  return mockWindow;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("clipboardBridge", () => {
  it("reads and writes through the native Android bridge when available", async () => {
    const readClipboard = vi.fn((requestId: string) => {
      window.dispatchEvent(
        new CustomEvent("termvale-android-clipboard-result", {
          detail: { requestId, ok: true, text: "echo latest-clip" },
        }),
      );
    });
    const writeClipboard = vi.fn((requestId: string) => {
      window.dispatchEvent(
        new CustomEvent("termvale-android-clipboard-result", {
          detail: { requestId, ok: true },
        }),
      );
    });
    installMockWindow({
      hasClipboardBridge: () => true,
      readClipboard,
      writeClipboard,
    });

    await expect(clipboardBridge.readText()).resolves.toBe("echo latest-clip");
    await expect(clipboardBridge.writeText("hello")).resolves.toBeUndefined();
    expect(readClipboard).toHaveBeenCalledTimes(1);
    expect(writeClipboard).toHaveBeenCalledWith(expect.any(String), "hello");
  });

  it("falls back to navigator.clipboard when native Android read reports failure", async () => {
    const fallbackRead = vi.fn().mockResolvedValue("from-web-clipboard");
    vi.stubGlobal("navigator", {
      clipboard: {
        readText: fallbackRead,
        writeText: vi.fn().mockResolvedValue(undefined),
      },
    });
    installMockWindow({
      hasClipboardBridge: () => true,
      readClipboard: (requestId: string) => {
        window.dispatchEvent(
          new CustomEvent("termvale-android-clipboard-result", {
            detail: { requestId, ok: false, error: "denied" },
          }),
        );
      },
    });

    await expect(clipboardBridge.readText()).resolves.toBe("from-web-clipboard");
    expect(fallbackRead).toHaveBeenCalledTimes(1);
  });

  it("rejects cleanly when no clipboard API is available", async () => {
    installMockWindow(undefined);
    vi.stubGlobal("navigator", {});
    await expect(clipboardBridge.readText()).rejects.toThrow("Clipboard read API unavailable");
    await expect(clipboardBridge.writeText("x")).rejects.toThrow("Clipboard write API unavailable");
  });
});
