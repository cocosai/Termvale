import React, { useEffect, useImperativeHandle, useRef } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon, type ISearchOptions } from "@xterm/addon-search";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { WebglAddon } from "@xterm/addon-webgl";
import { ClipboardPaste, Copy, Search, Trash2 } from "lucide-react";
import "@xterm/xterm/css/xterm.css";

import { apiBridge, clipboardBridge, isMobilePlatform } from "../../services/bridge";
import { getDictionary } from "../../i18n";
import { useContextMenu } from "../common/ContextMenu";
import { findMatchedAction, isBareCtrlC } from "../../shortcuts/registry";
import { useAppStore } from "../../store/useAppStore";
import { terminalBus, useSessionStore } from "../../store/useSessionStore";
import {
  buildTerminalFontStack,
  hexToRgbaSafe,
  resolveTerminalTheme,
} from "../../themes/terminalPresets";
import type { TerminalSettings } from "../../types/api";
import { hasActiveOverlay } from "../../utils/overlayStack";
import { TerminalSyntaxHighlighter } from "../../utils/terminalHighlighter";
import type { TerminalInput } from "../../utils/terminalPaste";

export interface SearchMatchStats {
  resultIndex: number;
  resultCount: number;
}

export interface TerminalHandle {
  focus: () => void;
  clear: () => void;
  getSelection: () => string;
  clearSelection: () => void;
  findNext: (query: string, opts?: ISearchOptions) => void;
  findPrev: (query: string, opts?: ISearchOptions) => void;
  clearSearch: () => void;
  sendBytes: (bytes: Uint8Array) => void;
  bracketedPaste: () => boolean;
  exportTranscript: () => string;
}

interface TerminalInstanceProps {
  /** Immutable UI tab key (terminal & scrollback stay mounted across in-place reconnects). */
  tabKey: string;
  /** Current live Rust SSH session ID. */
  sessionId: string;
  /** Whether this pane is currently rendered on screen (primary or split pane). */
  visible: boolean;
  /** Whether this pane holds active input focus. */
  active: boolean;
  onInput: (sessionId: string, input: TerminalInput, focused: boolean) => void;
  onOpenSearch: () => void;
  onSearchResults?: (tabKey: string, stats: SearchMatchStats | null) => void;
  onFocusPane?: (tabKey: string) => void;
}

function resolveBoldFontWeight(weight: number): "600" | "700" {
  // Semibold (600) keeps bold prompt/directory tokens crisp inside cell bounds without
  // heavy variable-font widening against regular (400) siblings.
  return weight >= 600 ? "700" : "600";
}

async function preloadTerminalFontFaces(
  rawFontFamily: string,
  fontSize: number,
  fontWeight: number,
  boldWeight: "600" | "700",
): Promise<void> {
  if (typeof document === "undefined" || !document.fonts?.load) return;
  const families = new Set<string>();
  for (const part of rawFontFamily.split(",")) {
    const clean = part.trim().replace(/^["']+|["']+$/g, "");
    if (!clean || clean.toLowerCase() === "monospace") continue;
    families.add(clean);
    if (clean.toLowerCase() === "cascadia code") {
      families.add("Cascadia Mono");
    }
  }
  if (families.size === 0) return;

  const queries: Promise<FontFace[]>[] = [];
  for (const fam of families) {
    const quoted = `"${fam.replace(/"/g, '\\"')}"`;
    for (const w of new Set(["400", "700", String(fontWeight), boldWeight])) {
      queries.push(document.fonts.load(`${w} ${fontSize}px ${quoted}`));
    }
  }
  await Promise.race([
    Promise.allSettled(queries),
    new Promise<void>((resolve) => setTimeout(resolve, 1200)),
  ]);
}

function buildXtermTheme(termCfg: TerminalSettings, hasBgImage: boolean) {
  const resolved = resolveTerminalTheme(termCfg);
  return {
    ...resolved,
    background: hasBgImage ? "rgba(0,0,0,0)" : resolved.background,
  };
}

function correctGlyphBlending(container: HTMLElement): (() => void) | undefined {
  const cleanups: (() => void)[] = [];
  for (const canvas of container.querySelectorAll<HTMLCanvasElement>(".xterm-screen > canvas")) {
    const gl = canvas.getContext("webgl2");
    if (!gl) continue;

    // xterm's SRC_ALPHA factor also squares glyph coverage in the alpha channel.
    // Use source-over alpha so light backgrounds don't bleed through stroke edges.
    const apply = () => {
      if (gl.getParameter(gl.BLEND_SRC_ALPHA) === gl.SRC_ALPHA) {
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      }
    };
    apply();
    canvas.addEventListener("webglcontextrestored", apply);
    cleanups.push(() => {
      canvas.removeEventListener("webglcontextrestored", apply);
      // Removing a canvas alone leaves its context alive until garbage collection.
      if (!gl.isContextLost()) gl.getExtension("WEBGL_lose_context")?.loseContext();
    });
  }
  if (cleanups.length === 0) return undefined;
  return () => {
    for (const fn of cleanups) fn();
  };
}

const encoder = new TextEncoder();

// Keep recent tabs warm without reserving a GPU context for every open session.
type Renderer = { addon: WebglAddon; releaseContext?: () => void };
type RendererRef = React.RefObject<Renderer | null>;
const idleRenderers = new Set<RendererRef>();
const MAX_IDLE_RENDERERS = 2;

function releaseRenderer(ref: RendererRef) {
  idleRenderers.delete(ref);
  const renderer = ref.current;
  ref.current = null;
  try {
    renderer?.addon.dispose();
    renderer?.releaseContext?.();
  } catch {
    // The context may already be lost.
  }
}

const TerminalInstanceInner = React.forwardRef<TerminalHandle, TerminalInstanceProps>(
  (
    {
      tabKey,
      sessionId,
      visible,
      active,
      onInput,
      onOpenSearch,
      onSearchResults,
      onFocusPane,
    },
    ref,
  ) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const termRef = useRef<Terminal | null>(null);
    const fitRef = useRef<FitAddon | null>(null);
    const searchRef = useRef<SearchAddon | null>(null);
    const webglRef = useRef<Renderer | null>(null);
    const highlighterRef = useRef<TerminalSyntaxHighlighter | null>(null);
    const lastSentSizeRef = useRef<{ cols: number; rows: number } | null>(null);
    const atlasDirtyRef = useRef(false);
    const appliedFontKeyRef = useRef("");
    const prevSessionIdRef = useRef(sessionId);
    const visibleRef = useRef(visible);
    visibleRef.current = visible;
    const activeRef = useRef(active);
    activeRef.current = active;
    const sessionIdRef = useRef(sessionId);
    sessionIdRef.current = sessionId;
    const onOpenSearchRef = useRef(onOpenSearch);
    onOpenSearchRef.current = onOpenSearch;
    const onSearchResultsRef = useRef(onSearchResults);
    onSearchResultsRef.current = onSearchResults;
    const onFocusPaneRef = useRef(onFocusPane);
    onFocusPaneRef.current = onFocusPane;
    const { show: showContextMenu } = useContextMenu();

    const terminalSettings = useAppStore((s) => s.settings.terminal);
    const mobilePlatform = isMobilePlatform();
    const hasBgImage = useAppStore((s) =>
      Boolean(s.settings.appearance.backgroundImagePath),
    );

    const writeToRemote = (bytes: Uint8Array) => {
      onInput(sessionIdRef.current, bytes, activeRef.current);
    };

    const runSafeSearch = (
      dir: "next" | "prev",
      q: string,
      opts?: ISearchOptions,
    ) => {
      if (!q) {
        searchRef.current?.clearDecorations();
        onSearchResultsRef.current?.(tabKey, null);
        return;
      }
      if (opts?.regex) {
        try {
          new RegExp(q);
        } catch {
          searchRef.current?.clearDecorations();
          onSearchResultsRef.current?.(tabKey, { resultIndex: -1, resultCount: 0 });
          return;
        }
      }
      const searchOptions: ISearchOptions = {
        decorations: {
          matchBackground: "#facc1544",
          activeMatchBackground: "#6c72ffaa",
          matchOverviewRuler: "#facc15",
          activeMatchColorOverviewRuler: "#6c72ff",
        },
        ...opts,
      };
      try {
        if (dir === "next") {
          searchRef.current?.findNext(q, searchOptions);
        } else {
          searchRef.current?.findPrevious(q, searchOptions);
        }
      } catch {
        searchRef.current?.clearDecorations();
        onSearchResultsRef.current?.(tabKey, { resultIndex: -1, resultCount: 0 });
      }
    };

    useImperativeHandle(ref, () => ({
      focus: () => termRef.current?.focus(),
      clear: () => termRef.current?.clear(),
      getSelection: () => termRef.current?.getSelection() ?? "",
      clearSelection: () => termRef.current?.clearSelection(),
      findNext: (q: string, opts?: ISearchOptions) => runSafeSearch("next", q, opts),
      findPrev: (q: string, opts?: ISearchOptions) => runSafeSearch("prev", q, opts),
      clearSearch: () => {
        searchRef.current?.clearDecorations();
        onSearchResultsRef.current?.(tabKey, null);
      },
      sendBytes: (bytes: Uint8Array) => {
        writeToRemote(bytes);
        termRef.current?.focus();
      },
      bracketedPaste: () => Boolean(termRef.current?.modes.bracketedPasteMode),
      exportTranscript: () => {
        const term = termRef.current;
        if (!term) return "";
        const buf = term.buffer.active;
        const lines: string[] = [];
        for (let i = 0; i < buf.length; i++) {
          const line = buf.getLine(i);
          if (line) lines.push(line.translateToString(true));
        }
        while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
        return lines.join("\n") + "\n";
      },
    }));

    // Mount xterm.js once per tabKey lifecycle (survives in-place reconnects!)
    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      const initialCfg = useAppStore.getState().settings.terminal;
      const initialBg = Boolean(
        useAppStore.getState().settings.appearance.backgroundImagePath,
      );

      const term = new Terminal({
        // SearchAddon uses the proposed registerDecoration API for match highlights.
        allowProposedApi: true,
        allowTransparency: true,
        fontFamily: buildTerminalFontStack(initialCfg.fontFamily),
        fontSize: initialCfg.fontSize,
        fontWeight: String(initialCfg.fontWeight) as
          | "300"
          | "400"
          | "500"
          | "600"
          | "700",
        fontWeightBold: resolveBoldFontWeight(initialCfg.fontWeight),
        lineHeight: initialCfg.lineHeight,
        letterSpacing: initialCfg.letterSpacing,
        cursorStyle: initialCfg.cursorStyle,
        cursorBlink: initialCfg.cursorBlink,
        scrollback: initialCfg.scrollback,
        smoothScrollDuration: 90,
        theme: buildXtermTheme(initialCfg, initialBg),
      });

      const fitAddon = new FitAddon();
      const searchAddon = new SearchAddon();
      // Copy clicked URLs cleanly instead of opening an unstyled WebView2 popup window.
      const linksAddon = new WebLinksAddon((_ev, uri) => {
        void clipboardBridge
          .writeText(uri)
          .then(() => {
            const isZh = useAppStore.getState().settings.locale === "zh-CN";
            useAppStore
              .getState()
              .pushToast("info", isZh ? `已复制链接：${uri}` : `Copied URL: ${uri}`);
          })
          .catch(() => {});
      });

      term.loadAddon(fitAddon);
      term.loadAddon(searchAddon);
      term.loadAddon(linksAddon);
      term.open(container);

      const searchDisp = searchAddon.onDidChangeResults((ev) => {
        onSearchResultsRef.current?.(tabKey, {
          resultIndex: ev.resultIndex,
          resultCount: ev.resultCount,
        });
      });

      termRef.current = term;
      fitRef.current = fitAddon;
      searchRef.current = searchAddon;

      const doCopy = () => {
        const selected = term.getSelection();
        if (selected) {
          void clipboardBridge.writeText(selected).catch(() => {});
        }
      };

      const doPaste = () => {
        const sid = sessionIdRef.current;
        const targets = useSessionStore.getState().broadcastIds;
        void clipboardBridge
          .readText()
          .then((text) => {
            if (text && sid === sessionIdRef.current && activeRef.current &&
              termRef.current === term && targets === useSessionStore.getState().broadcastIds) {
              onInput(sid, { text }, true);
            }
          })
          .catch(() => {});
      };

      term.attachCustomKeyEventHandler((ev: KeyboardEvent) => {
        if (ev.type !== "keydown") return true;
        if (hasActiveOverlay()) return false;

        const { settings, updateSettings, setSessionPickerOpen } =
          useAppStore.getState();
        const { shortcuts } = settings;

        if (shortcuts.smartCtrlC && isBareCtrlC(ev)) {
          if (term.hasSelection()) {
            ev.preventDefault();
            doCopy();
            term.clearSelection();
            return false;
          }
          return true;
        }

        const action = findMatchedAction(ev, shortcuts.bindings);
        if (!action) return true;

        ev.preventDefault();
        switch (action) {
          case "copy":
            doCopy();
            return false;
          case "paste":
            doPaste();
            return false;
          case "find":
            onOpenSearchRef.current();
            return false;
          case "clearTerminal":
            term.clear();
            return false;
          case "toggleSftp":
            useSessionStore.getState().toggleDrawer("sftp");
            return false;
          case "newTab":
            setSessionPickerOpen(true);
            return false;
          case "closeTab":
            void useSessionStore.getState().closeSession(sessionIdRef.current);
            return false;
          case "nextTab":
            useSessionStore.getState().cycleTab(1);
            return false;
          case "prevTab":
            useSessionStore.getState().cycleTab(-1);
            return false;
          case "zoomIn":
            void updateSettings((prev) => ({
              ...prev,
              terminal: {
                ...prev.terminal,
                fontSize: Math.min(26, prev.terminal.fontSize + 1),
              },
            }));
            return false;
          case "zoomOut":
            void updateSettings((prev) => ({
              ...prev,
              terminal: {
                ...prev.terminal,
                fontSize: Math.max(10, prev.terminal.fontSize - 1),
              },
            }));
            return false;
          case "zoomReset":
            void updateSettings((prev) => ({
              ...prev,
              terminal: { ...prev.terminal, fontSize: 14 },
            }));
            return false;
          default:
            return true;
        }
      });

      const onContextMenu = (e: MouseEvent) => {
        // On touch devices long-press is reserved for text selection (and Copy/Paste live in
        // the one-tap mobile bar); never fire accidental right-click paste or popups.
        if (isMobilePlatform()) return;
        const { settings } = useAppStore.getState();
        if (e.shiftKey || !settings.terminal.rightClickSmartAction) {
          const t = getDictionary(settings.locale);
          showContextMenu(e, [
            { label: t.terminal.copySelection, icon: Copy, shortcut: "Ctrl+C", disabled: !term.hasSelection(), onSelect: doCopy },
            { label: t.terminal.pasteClipboard, icon: ClipboardPaste, shortcut: "Ctrl+V", onSelect: doPaste },
            { separator: true },
            { label: t.terminal.searchInTerm, icon: Search, onSelect: () => onOpenSearchRef.current() },
            { label: t.terminal.clearScreen, icon: Trash2, onSelect: () => term.clear() },
          ], t.contextMenu.actions);
          return;
        }
        e.preventDefault();
        if (term.hasSelection()) {
          doCopy();
          term.clearSelection();
        } else {
          doPaste();
        }
      };
      container.addEventListener("contextmenu", onContextMenu);
      const onPaste = (e: ClipboardEvent) => {
        if (!e.clipboardData) return;
        e.preventDefault();
        e.stopPropagation();
        const text = e.clipboardData.getData("text/plain");
        if (text) onInput(sessionIdRef.current, { text }, activeRef.current);
      };
      container.addEventListener("paste", onPaste, true);

      const inputDisp = term.onData((data) => {
        writeToRemote(encoder.encode(data));
      });

      const binDisp = term.onBinary((data) => {
        const bytes = new Uint8Array(data.length);
        for (let i = 0; i < data.length; i++) bytes[i] = data.charCodeAt(i) & 0xff;
        onInput(sessionIdRef.current, bytes, false);
      });

      // rAF-coalesced output queue so high-throughput streams stay silky 60fps
      const highlighter = new TerminalSyntaxHighlighter();
      highlighterRef.current = highlighter;
      let queuedChunks: Uint8Array[] = [];
      let queuedBytes = 0;
      let rafFlushId: number | null = null;

      const flushOutputQueue = () => {
        rafFlushId = null;
        if (queuedChunks.length === 0) return;
        let combined: Uint8Array;
        if (queuedChunks.length === 1) {
          combined = queuedChunks[0];
        } else {
          combined = new Uint8Array(queuedBytes);
          let offset = 0;
          for (const c of queuedChunks) {
            combined.set(c, offset);
            offset += c.length;
          }
        }
        queuedChunks = [];
        queuedBytes = 0;

        const highlightOn =
          useAppStore.getState().settings.terminal.syntaxHighlight !== false;
        const styled = highlighter.process(combined, highlightOn);
        if (styled) {
          term.write(styled);
        }
      };

      const unsubBus = terminalBus.subscribe(tabKey, (chunk) => {
        queuedChunks.push(chunk);
        queuedBytes += chunk.length;
        if (queuedBytes >= 64 * 1024) {
          if (rafFlushId !== null) {
            cancelAnimationFrame(rafFlushId);
            rafFlushId = null;
          }
          flushOutputQueue();
        } else if (rafFlushId === null) {
          rafFlushId = requestAnimationFrame(flushOutputQueue);
        }
      });

      let resizeTimer: ReturnType<typeof setTimeout> | null = null;
      const syncSize = () => {
        try {
          if (container.clientWidth < 20 || container.clientHeight < 20) return;
          fitAddon.fit();
          if (term.cols > 0 && term.rows > 0) {
            const prev = lastSentSizeRef.current;
            if (!prev || prev.cols !== term.cols || prev.rows !== term.rows) {
              lastSentSizeRef.current = { cols: term.cols, rows: term.rows };
              void apiBridge
                .resizeSsh(sessionIdRef.current, term.cols, term.rows)
                .catch(() => {});
            }
          }
        } catch {
          // Container may be hidden
        }
      };

      const observer = new ResizeObserver(() => {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(syncSize, 55);
      });
      observer.observe(container);
      const initialFit = requestAnimationFrame(syncSize);

      return () => {
        cancelAnimationFrame(initialFit);
        if (rafFlushId !== null) cancelAnimationFrame(rafFlushId);
        if (resizeTimer) clearTimeout(resizeTimer);
        observer.disconnect();
        container.removeEventListener("contextmenu", onContextMenu);
        container.removeEventListener("paste", onPaste, true);
        unsubBus();
        searchDisp.dispose();
        inputDisp.dispose();
        binDisp.dispose();
        releaseRenderer(webglRef);
        term.dispose();
        termRef.current = null;
        fitRef.current = null;
        searchRef.current = null;
        highlighterRef.current = null;
      };
    }, [tabKey, onInput]);

    // On in-place reconnect (backend sessionId changes while tabKey stays mounted):
    // 1. Reset highlighter state and cleanly exit any trapped alt-screen / mouse-tracking modes.
    // 2. Reset lastSentSizeRef ONLY on sessionId change (never on tab visibility switches!) so new PTY gets exact cols/rows.
    useEffect(() => {
      const isReconnect = prevSessionIdRef.current !== sessionId;
      prevSessionIdRef.current = sessionId;
      lastSentSizeRef.current = null;

      const term = termRef.current;
      if (isReconnect) {
        highlighterRef.current?.reset();
        if (term) {
          term.write(
            "\x1b[?1049l\x1b[?1047l\x1b[?47l\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?2004l\x1b[0m",
          );
        }
      }

      if (visibleRef.current && term && term.cols > 0 && term.rows > 0) {
        lastSentSizeRef.current = { cols: term.cols, rows: term.rows };
        void apiBridge.resizeSsh(sessionId, term.cols, term.rows).catch(() => {});
      }
    }, [sessionId]);

    // Live-apply DIY typography, colors, cursor, and scrollback (WITHOUT depending on `visible` so tab switches never rebuild atlases!)
    useEffect(() => {
      const term = termRef.current;
      if (!term) return;
      let cancelled = false;

      const targetStack = buildTerminalFontStack(terminalSettings.fontFamily);
      const boldWeight = resolveBoldFontWeight(terminalSettings.fontWeight);
      const desiredFontKey = `${targetStack}|${terminalSettings.fontSize}|${terminalSettings.fontWeight}|${boldWeight}|${terminalSettings.lineHeight}|${terminalSettings.letterSpacing}`;

      const fitAndResize = () => {
        if (cancelled || termRef.current !== term) return;
        try {
          const el = containerRef.current;
          if (!el || el.clientWidth < 20 || el.clientHeight < 20) return;
          fitRef.current?.fit();
          if (term.cols > 0 && term.rows > 0) {
            const prev = lastSentSizeRef.current;
            if (!prev || prev.cols !== term.cols || prev.rows !== term.rows) {
              lastSentSizeRef.current = { cols: term.cols, rows: term.rows };
              void apiBridge
                .resizeSsh(sessionIdRef.current, term.cols, term.rows)
                .catch(() => {});
            }
          }
        } catch {
          // ignore
        }
      };

      // Apply theme, cursor, and scrollback immediately so theme/color switches never wait on fonts.
      term.options.cursorStyle = terminalSettings.cursorStyle;
      term.options.cursorBlink = terminalSettings.cursorBlink;
      term.options.scrollback = terminalSettings.scrollback;
      term.options.theme = buildXtermTheme(terminalSettings, hasBgImage);

      const applyFontWithMeasuredMetrics = () => {
        if (cancelled || termRef.current !== term || !visibleRef.current) return;
        // Toggle through generic monospace when the stack string already matches so xterm's
        // OffscreenCanvas charSizeService and WebGL charAtlas ALWAYS re-measure the newly loaded font.
        if (term.options.fontFamily === targetStack) {
          term.options.fontFamily = "monospace";
        }
        term.options.fontSize = terminalSettings.fontSize;
        term.options.fontWeight = String(terminalSettings.fontWeight) as
          | "300"
          | "400"
          | "500"
          | "600"
          | "700";
        term.options.fontWeightBold = boldWeight;
        term.options.lineHeight = terminalSettings.lineHeight;
        term.options.letterSpacing = terminalSettings.letterSpacing;
        term.options.fontFamily = targetStack;

        appliedFontKeyRef.current = desiredFontKey;
        atlasDirtyRef.current = false;
        try {
          term.clearTextureAtlas();
          if (term.rows > 0) term.refresh(0, term.rows - 1);
        } catch {
          // ignore
        }
        requestAnimationFrame(fitAndResize);
      };

      if (visibleRef.current) {
        atlasDirtyRef.current = false;
        try {
          term.clearTextureAtlas();
          if (term.rows > 0) term.refresh(0, term.rows - 1);
        } catch {
          // ignore
        }
        // Preload target WOFF2 faces BEFORE assigning fontFamily/re-measuring so WebGL never
        // bakes fallback metrics into its charAtlas.
        void preloadTerminalFontFaces(
          terminalSettings.fontFamily,
          terminalSettings.fontSize,
          terminalSettings.fontWeight,
          boldWeight,
        ).then(applyFontWithMeasuredMetrics);
      } else {
        // Defer font measurement & atlas rebuild until the terminal tab becomes visible again
        // (measuring inside `display: none` returns stale/zero layout metrics!).
        atlasDirtyRef.current = true;
      }

      return () => {
        cancelled = true;
      };
    }, [terminalSettings, hasBgImage]);

    useEffect(() => {
      const term = termRef.current;
      if (!term) return;

      // Android WebView GPU contexts are not reliable across devices. A
      // terminal should remain usable with the canvas renderer rather than
      // taking down the whole activity when WebGL allocation fails natively.
      if (mobilePlatform || !terminalSettings.webglRenderer) {
        releaseRenderer(webglRef);
        if (visible && term.rows > 0) term.refresh(0, term.rows - 1);
        return;
      }
      if (!visible) {
        if (!webglRef.current) return;
        idleRenderers.add(webglRef);
        if (idleRenderers.size > MAX_IDLE_RENDERERS) {
          const oldest = idleRenderers.values().next().value;
          if (oldest) releaseRenderer(oldest);
        }
        return () => { idleRenderers.delete(webglRef); };
      }
      if (webglRef.current) return;
      try {
        const webgl = new WebglAddon();
        const renderer: Renderer = { addon: webgl };
        webglRef.current = renderer;
        webgl.onContextLoss(() => {
          if (webglRef.current === renderer) releaseRenderer(webglRef);
        });
        term.loadAddon(webgl);
        if (term.element) renderer.releaseContext = correctGlyphBlending(term.element);
        try {
          term.clearTextureAtlas();
        } catch {
          // ignore
        }
        if (term.rows > 0) term.refresh(0, term.rows - 1);
      } catch {
        releaseRenderer(webglRef);
      }
    }, [visible, terminalSettings.webglRenderer, mobilePlatform, tabKey, onInput]);

    // Fit & focus when pane becomes visible/active; rebuild font metrics + WebGL atlas if changed while hidden.
    useEffect(() => {
      if (!visible) return;
      let cancelled = false;
      const cfg = useAppStore.getState().settings.terminal;
      const targetStack = buildTerminalFontStack(cfg.fontFamily);
      const boldWeight = resolveBoldFontWeight(cfg.fontWeight);
      const desiredFontKey = `${targetStack}|${cfg.fontSize}|${cfg.fontWeight}|${boldWeight}|${cfg.lineHeight}|${cfg.letterSpacing}`;
      const needsFontSync =
        atlasDirtyRef.current || appliedFontKeyRef.current !== desiredFontKey;

      const syncVisiblePane = () => {
        if (cancelled) return;
        try {
          const term = termRef.current;
          const el = containerRef.current;
          if (!term || !el || el.clientWidth < 20 || el.clientHeight < 20) return;

          if (needsFontSync) {
            if (term.options.fontFamily === targetStack) {
              term.options.fontFamily = "monospace";
            }
            term.options.fontSize = cfg.fontSize;
            term.options.fontWeight = String(cfg.fontWeight) as
              | "300"
              | "400"
              | "500"
              | "600"
              | "700";
            term.options.fontWeightBold = boldWeight;
            term.options.lineHeight = cfg.lineHeight;
            term.options.letterSpacing = cfg.letterSpacing;
            term.options.fontFamily = targetStack;
            appliedFontKeyRef.current = desiredFontKey;
            atlasDirtyRef.current = false;
            term.clearTextureAtlas();
            if (term.rows > 0) term.refresh(0, term.rows - 1);
          }

          fitRef.current?.fit();
          if (term.cols > 0 && term.rows > 0) {
            const prev = lastSentSizeRef.current;
            if (!prev || prev.cols !== term.cols || prev.rows !== term.rows) {
              lastSentSizeRef.current = { cols: term.cols, rows: term.rows };
              void apiBridge
                .resizeSsh(sessionIdRef.current, term.cols, term.rows)
                .catch(() => {});
            }
          }
          if (active) {
            term.focus();
          }
        } catch {
          // ignore
        }
      };

      const frame = requestAnimationFrame(() => {
        if (needsFontSync) {
          void preloadTerminalFontFaces(
            cfg.fontFamily,
            cfg.fontSize,
            cfg.fontWeight,
            boldWeight,
          ).then(() => {
            if (!cancelled) requestAnimationFrame(syncVisiblePane);
          });
        } else {
          syncVisiblePane();
        }
      });

      return () => {
        cancelled = true;
        cancelAnimationFrame(frame);
      };
    }, [visible, active]);

    const resolvedTheme = resolveTerminalTheme(terminalSettings);
    const containerBg = hasBgImage
      ? hexToRgbaSafe(resolvedTheme.background, 0.72)
      : resolvedTheme.background;

    return (
      <div
        ref={containerRef}
        onFocus={() => onFocusPaneRef.current?.(tabKey)}
        onMouseDown={() => onFocusPaneRef.current?.(tabKey)}
        className="w-full h-full overflow-hidden"
        style={{
          display: visible ? "block" : "none",
          background: containerBg,
        }}
      />
    );
  },
);

TerminalInstanceInner.displayName = "TerminalInstance";
export const TerminalInstance = React.memo(TerminalInstanceInner);
