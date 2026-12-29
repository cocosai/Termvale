/**
 * ANSI-aware, zero-latency client-side terminal syntax highlighter.
 *
 * Why this exists:
 * Many stock Linux / Debian / CentOS / network-device SSH shells (especially `root`
 * prompts and plain command stderr like `-bash: docker: command not found`) emit
 * zero ANSI color codes by default, making every multi-color theme preset look
 * monochrome.
 *
 * Safety guarantees:
 * 1. Uses standard ANSI 16-color foreground SGR codes (`\x1b[31m`..`\x1b[96m` + `\x1b[39m`)
 *    so EVERY active color preset AND all 16 DIY ANSI color swatches recolor both new
 *    and already-printed terminal output instantaneously via xterm.js's palette.
 * 2. Automatically bypasses any text where the remote shell already set ANSI colors.
 * 3. Automatically bypasses alternate-screen TUI applications (`vim`, `htop`, `top`,
 *    `nano`, `less`, `tmux`, `man`) via DECSET `?1049h` / `?1047h` / `?47h`.
 * 4. Preserves split escape sequences and multibyte UTF-8 characters across SSH packets.
 * 5. Never injects escapes into single-character keystroke echoes or control codes.
 */

const FG_RESET = "\x1b[39m";
const C_RED = "\x1b[31m";
const C_GREEN = "\x1b[32m";
const C_YELLOW = "\x1b[33m";
const C_BLUE = "\x1b[34m";
const C_MAGENTA = "\x1b[35m";
const C_CYAN = "\x1b[36m";
const C_BDIR = "\x1b[01;34m";
const C_DIM = "\x1b[90m";
const C_BRED = "\x1b[91m";
const C_BGREEN = "\x1b[92m";
const C_BCYAN = "\x1b[96m";

interface PlainRunContext {
  atLineStart: boolean;
  afterWhitespace: boolean;
}

type FileResourceKind = "doc" | "config" | "script" | "log" | "archive" | "plain";

const DOC_EXACT = new Set([
  "readme",
  "license",
  "licence",
  "copying",
  "changelog",
  "contributing",
  "authors",
  "notice",
]);

const CONFIG_EXACT = new Set([
  "dockerfile",
  "makefile",
  "procfile",
  "gemfile",
  "rakefile",
  "justfile",
  "caddyfile",
  "vagrantfile",
]);

const SCRIPT_EXT_RE =
  /\.(?:sh|bash|zsh|fish|ksh|csh|ps1|psm1|psd1|bat|cmd|py|rb|pl|lua|awk|js|mjs|cjs|ts|tsx|jsx|go|rs|service)$/i;
const DOC_EXT_RE = /\.(?:md|markdown|mdx|rst|adoc|org)$/i;
const CONFIG_EXT_RE =
  /\.(?:yaml|yml|toml|json|jsonc|ini|conf|cfg|xml|properties|env|tf|hcl)$/i;
const ARCHIVE_EXT_RE =
  /\.(?:tar\.gz|tar\.xz|tar\.bz2|tar\.zst|tgz|tbz2|txz|zip|gz|xz|bz2|zst|7z|rar|deb|rpm|apk|dmg|iso|whl)$/i;
const ORDINARY_EXT_RE =
  /\.(?:lock|txt|text|csv|tsv|pdf|doc|docx|xls|xlsx|ppt|pptx|png|jpg|jpeg|gif|svg|webp|ico|bmp|avif|mp3|wav|flac|mp4|mkv|mov|woff|woff2|ttf|otf|eot|db|sqlite|sqlite3|sql|bak|tmp|temp|swp|swo|pid|sock|sum|mod|map|css|scss|less|sass|html|htm|wasm|dat|raw)$/i;

/**
 * Classifies a filename into a visually distinct resource role so markdown docs,
 * yaml/env configs, shell scripts, logs, archives, and ordinary files never clash
 * with `user@host` prompt colors (especially under WSL NTFS `0777` `ls --color`).
 */
export function classifyFileResource(token: string): FileResourceKind | null {
  if (!token || token.startsWith("-") || token.startsWith("+")) return null;
  const clean = token.replace(/\*+$/, "");
  const lower = clean.toLowerCase();
  const base = lower.includes("/") ? lower.slice(lower.lastIndexOf("/") + 1) : lower;
  if (!base || base === "." || base === "..") return null;

  // 1. Archive packages take precedence before `.gz`/`.xz` or doc names
  if (ARCHIVE_EXT_RE.test(base)) return "archive";
  // 2. Shell scripts & source scripts (`env.sh` belongs here rather than env config)
  if (SCRIPT_EXT_RE.test(base)) return "script";
  // 3. Markdown & documentation (`README.md`, `README`, `LICENSE`, etc.)
  if (
    DOC_EXT_RE.test(base) ||
    DOC_EXACT.has(base) ||
    base.startsWith("readme.") ||
    base.startsWith("changelog.")
  ) {
    return "doc";
  }
  // 4. Env & structured config manifests (`.env`, `.env.local`, `compose.yaml`, etc.)
  if (
    base === ".env" ||
    base.startsWith(".env.") ||
    CONFIG_EXT_RE.test(base) ||
    CONFIG_EXACT.has(base)
  ) {
    return "config";
  }
  // 5. Log outputs
  if (base.endsWith(".log")) return "log";
  // 6. Known ordinary non-executable files (e.g. `install.lock`, `.txt`, `.png`)
  if (ORDINARY_EXT_RE.test(base)) return "plain";
  return null;
}

function colorForFileKind(kind: FileResourceKind): string | null {
  switch (kind) {
    case "doc":
      return C_MAGENTA;
    case "config":
      return C_YELLOW;
    case "script":
      return C_GREEN;
    case "log":
      return C_DIM;
    case "archive":
      return C_RED;
    case "plain":
      return null;
  }
}

function stylePromptIdentity(
  user: string,
  at: string,
  host: string,
  endReset = FG_RESET,
  bold = false,
): string {
  const isRoot = user === "root";
  const prefix = bold ? (isRoot ? "\x1b[1;91m" : "\x1b[1;36m") : isRoot ? C_BRED : C_CYAN;
  const reset = bold && endReset === FG_RESET ? "\x1b[22;39m" : endReset;
  return `${prefix}${user}${at}${host}${reset}`;
}

/**
 * Rewrites GNU `ls --color` directory background fills (`ow=34;42`, `tw=30;42`, `st=37;44`, etc.)
 * and NTFS `01;32m` executable floods into clean, readable foreground-only categories without
 * painting solid background blocks over directory names.
 */
function rewriteLsTokenSgr(params: string, token: string, endReset: string): string | null {
  if (!params) return null;
  const parts = params.split(";");
  let hasGreenFg = false;
  let hasBgFg = false;
  let hasNoisyBg = false;

  for (const raw of parts) {
    const code = raw === "" ? 0 : Number(raw);
    if (Number.isNaN(code)) return null;
    if (code === 0 || code === 1) continue;
    if (code === 32 || code === 92) {
      hasGreenFg = true;
    } else if (code === 30 || code === 34 || code === 37 || code === 90 || code === 94 || code === 97) {
      hasBgFg = true;
    } else if (code === 41 || code === 42 || code === 43 || code === 44 || code === 102 || code === 104) {
      hasNoisyBg = true;
    } else {
      return null;
    }
  }

  if (hasNoisyBg && (hasBgFg || hasGreenFg)) {
    const kind = classifyFileResource(token);
    if (kind) {
      const targetColor = colorForFileKind(kind);
      return targetColor ? `${targetColor}${token}${endReset}` : token;
    }
    return `${C_BDIR}${token}${endReset}`;
  }

  if (!hasNoisyBg && hasGreenFg && !hasBgFg) {
    const kind = classifyFileResource(token);
    if (!kind) return null;
    const targetColor = colorForFileKind(kind);
    return targetColor ? `${targetColor}${token}${endReset}` : token;
  }

  return null;
}

function wrap(color: string, text: string): string {
  return `${color}${text}${FG_RESET}`;
}

/**
 * Matches standard Unix/Linux/network shell prompts at the start of a printable segment:
 *   - `root@localhost:~# `
 *   - `ubuntu@prod-edge:~/deployments$ `
 *   - `[root@web01 /etc/nginx]# `
 */
const PROMPT_RE =
  /^(\[?)([a-zA-Z0-9._-]+)(@)([a-zA-Z0-9._-]+)([:\s]+)([^\s\]#$%>]+)(\]?)([#$%>])(?:\s+(.*)|\s*)$/;

/**
 * Matches `-bash: docker: command not found` / `bash: ...: No such file or directory`
 */
const SHELL_ERR_RE =
  /^(-?(?:ba|z|a|da|c|k|tc|fi)?sh:\s*)(.+?)(:\s*)(.+)$/;

/**
 * Matches standard POSIX `ls -l` lines (when remote `ls` runs without `--color`):
 *   `drwxr-xr-x 18 root root 4096 Dec 10 11:20 etc`
 */
const LS_LONG_RE =
  /^([dlcbps-][rwxstST-]{9}[+@.]?)(\s+\d+\s+)(\S+)(\s+)(\S+)(\s+)(\S+)(\s+[A-Z][a-z]{2}\s+\d+\s+[\d:]+|\s+\d{4}-\d{2}-\d{2}\s+[\d:]+)(\s+)(.+)$/;

/**
 * Single-pass ordered token regex for general plain-text terminal output.
 * Earlier branches win cleanly without nested re-matching.
 */
const TOKEN_RE = new RegExp(
  [
    // 1. URLs (http/https/ssh/ws)
    `(?<url>https?:\\/\\/[^\\s"'<>]+)`,
    // 2. Quoted strings (double or single, short inline literals)
    `(?<str>"[^"\\r\\n]{1,80}"|'[^'\\r\\n]{1,80}')`,
    // 3. Error phrases & critical keywords
    `(?<err>\\b(?:command not found|permission denied|access denied|connection refused|no such file or directory|segmentation fault|out of memory|syntax error|not found|fatal|error|err|failed|failure|fail|denied|refused|exception|critical|panic|unreachable|dead|inactive|killed|aborted|404|500|502|503|504)\\b)`,
    // 4. Warning phrases & ^C interrupt markers
    `(?<warn>\\^C|\\b(?:warning|warn|deprecated|timeout|timed out|retry|retrying|caution|pending|waiting|disabled|degraded|401|403)\\b)`,
    // 5. Success / active states
    `(?<ok>\\b(?:success|succeeded|active|running|connected|ready|enabled|online|listening|healthy|passed|completed|done|ok|200|201)\\b)`,
    // 6. IPv4 addresses (optional :port or /cidr)
    `(?<ip>\\b(?:\\d{1,3}\\.){3}\\d{1,3}(?::\\d{1,5}|\\/\\d{1,2})?\\b)`,
    // 7. Timestamps / ISO dates / kernel versions
    `(?<time>\\b\\d{4}-\\d{2}-\\d{2}(?:[T ]\\d{2}:\\d{2}:\\d{2})?\\b|\\b\\d{2}:\\d{2}:\\d{2}\\b|\\b\\d+\\.\\d+\\.\\d+(?:-[\\w.-]+)?\\b)`,
    // 8. CLI flags (--flag or -f) delimited at token boundaries (never `-dir/` mid-path)
    `(?<flag>(?:^|\\s)--?[a-zA-Z][a-zA-Z0-9-]*(?=$|[\\s=,:;]))`,
    // 9. Full POSIX paths (/etc/nginx/..., ~/...) matched before standalone filenames
    `(?<path>(?:~|\\.{1,2})?\\/(?:[\\w.@+-]+\\/)*[\\w.@+-]*)`,
    // 10. Dot-env files (`.env`, `.env.local`) after whitespace/line-start
    `(?<envdot>(?:^|\\s)\\.env(?:\\.[a-zA-Z0-9._-]+)?(?=$|[\\s,:;]))`,
    // 11. Archive / package filenames
    `(?<archive>\\b[\\w.-]+\\.(?:tar\\.gz|tar\\.xz|tar\\.bz2|tar\\.zst|tgz|tbz2|txz|zip|gz|xz|bz2|zst|7z|rar|deb|rpm|apk|dmg|iso|whl)(?![/\\w-]))`,
    // 12. Shell & script files (`env.sh`, `doctor.sh`, `bootstrap-wsl.sh`)
    `(?<script>\\b[\\w.-]+\\.(?:sh|bash|zsh|fish|ksh|csh|ps1|psm1|psd1|bat|cmd|py|rb|pl|lua|awk|js|mjs|cjs|ts|tsx|jsx|go|rs|service)(?![/\\w-]))`,
    // 13. Markdown & repo documentation (`README.md`, `LICENSE`)
    `(?<doc>\\b(?:README(?:\\.[a-zA-Z0-9._-]+)?|LICENSE(?:\\.[a-zA-Z0-9._-]+)?|CHANGELOG(?:\\.[a-zA-Z0-9._-]+)?|[\\w.-]+\\.(?:md|markdown|mdx|rst|adoc|org))(?![/\\w-]))`,
    // 14. Environment & YAML/TOML/JSON config manifests (`compose.yaml`, `config.toml`)
    `(?<cfg>\\b[\\w.-]+\\.(?:yaml|yml|toml|json|jsonc|ini|conf|cfg|xml|properties|env|tf|hcl)(?![/\\w-]))`,
    // 15. Log files (`install-*.log`)
    `(?<logfile>\\b[\\w.-]+\\.log(?![/\\w-]))`,
    // 16. Sizes & percentages (42.5 MB, 99.1%, 12ms)
    `(?<metric>\\b\\d+(?:\\.\\d+)?\\s?(?:%|KB|MB|GB|TB|KiB|MiB|GiB|ms|s|Hz|GHz)\\b)`,
  ].join("|"),
  "gi",
);

function highlightTokens(text: string, afterWhitespace: boolean): string {
  if (text.length < 2) return text;
  TOKEN_RE.lastIndex = 0;

  let hasMatch = false;
  const out = text.replace(TOKEN_RE, (...args) => {
    const match = args[0] as string;
    const offset = args[args.length - 3] as number;
    const groups = args[args.length - 1] as Record<string, string | undefined>;

    if (groups.flag) {
      // Never color a leading `-flag` at chunk offset 0 unless preceded by whitespace/newline,
      // preventing split packets like `dev` + `-environment/` from miscoloring.
      const leadSpace = /^\s/.test(match);
      if (!leadSpace && offset === 0 && !afterWhitespace) {
        return match;
      }
      hasMatch = true;
      const prefix = leadSpace ? match[0] : "";
      const body = leadSpace ? match.slice(1) : match;
      return `${prefix}${wrap(C_BCYAN, body)}`;
    }

    if (groups.envdot) {
      const leadSpace = /^\s/.test(match);
      if (!leadSpace && offset === 0 && !afterWhitespace) {
        return match;
      }
      hasMatch = true;
      const prefix = leadSpace ? match[0] : "";
      const body = leadSpace ? match.slice(1) : match;
      return `${prefix}${wrap(C_YELLOW, body)}`;
    }

    hasMatch = true;
    if (groups.url) return wrap(C_BLUE, match);
    if (groups.str) return wrap(C_YELLOW, match);
    if (groups.err) return wrap(C_RED, match);
    if (groups.warn) return wrap(C_YELLOW, match);
    if (groups.ok) return wrap(C_BGREEN, match);
    if (groups.ip) return wrap(C_CYAN, match);
    if (groups.time) return wrap(C_MAGENTA, match);
    if (groups.archive) return wrap(C_RED, match);
    if (groups.script) return wrap(C_GREEN, match);
    if (groups.doc) return wrap(C_MAGENTA, match);
    if (groups.cfg) return wrap(C_YELLOW, match);
    if (groups.logfile) return wrap(C_DIM, match);
    if (groups.path) {
      // Avoid coloring bare "/" alone
      if (match === "/") return match;
      return wrap(C_BLUE, match);
    }
    if (groups.metric) return wrap(C_BCYAN, match);
    return match;
  });

  return hasMatch ? out : text;
}

function highlightPrintableRun(text: string, ctx: PlainRunContext): string {
  // Single-char interactive typing echo -> never touch
  if (text.length < 2) return text;

  // 1. Prompt prefix highlighting (`root@localhost:~# ...`) only at true line start
  if (ctx.atLineStart) {
    const pm = PROMPT_RE.exec(text);
    if (pm) {
      const [
        full,
        openBr,
        user,
        at,
        host,
        sep,
        dir,
        closeBr,
        sigil,
        rest,
      ] = pm;
      const prefixLen =
        openBr.length +
        user.length +
        at.length +
        host.length +
        sep.length +
        dir.length +
        closeBr.length +
        sigil.length;
      const afterSigil = full.slice(prefixLen);
      const leadingSpaces = /^(\s*)/.exec(afterSigil)?.[1] ?? "";
      const styledPrompt =
        (openBr ? wrap(C_DIM, openBr) : "") +
        stylePromptIdentity(user, at, host, FG_RESET) +
        wrap(C_DIM, sep) +
        wrap(C_BLUE, dir) +
        (closeBr ? wrap(C_DIM, closeBr) : "") +
        wrap(C_DIM, sigil) +
        leadingSpaces;

      return styledPrompt + (rest ? highlightTokens(rest, leadingSpaces.length > 0) : "");
    }

    // 2. Shell error lines (`-bash: docker: command not found`)
    const sm = SHELL_ERR_RE.exec(text);
    if (sm) {
      const [, shellPrefix, subject, colon, detail] = sm;
      return (
        wrap(C_DIM, shellPrefix) +
        wrap(C_YELLOW, subject) +
        wrap(C_DIM, colon) +
        highlightTokens(detail, true)
      );
    }

    // 3. Plain `ls -l` listing rows
    const lm = LS_LONG_RE.exec(text);
    if (lm) {
      const [, perms, links, owner, sp1, grp, sp2, size, date, sp3, name] = lm;
      const isDir = perms.startsWith("d");
      const isLink = perms.startsWith("l");
      const isExec = !isDir && !isLink && perms.includes("x");
      const permColor = isDir ? C_BLUE : isLink ? C_BCYAN : isExec ? C_GREEN : C_DIM;
      const kind = !isDir && !isLink ? classifyFileResource(name) : null;
      const kindColor = kind ? colorForFileKind(kind) : null;
      const styledName = isDir
        ? wrap(C_BLUE, name)
        : isLink
          ? wrap(C_BCYAN, name)
          : kind
            ? kindColor
              ? wrap(kindColor, name)
              : name
            : isExec
              ? wrap(C_GREEN, name)
              : highlightTokens(name, true);
      return (
        wrap(permColor, perms) +
        wrap(C_DIM, links) +
        wrap(C_DIM, owner) +
        sp1 +
        wrap(C_DIM, grp) +
        sp2 +
        wrap(C_YELLOW, size) +
        wrap(C_MAGENTA, date) +
        sp3 +
        styledName
      );
    }

    // 4. Banner lead-ins (`Last login: ...`)
    if (text.startsWith("Last login:")) {
      return wrap(C_DIM, "Last login:") + highlightTokens(text.slice(11), true);
    }
  }

  return highlightTokens(text, ctx.afterWhitespace);
}

interface RemoteColorState {
  fg: boolean;
  bg: boolean;
}

function applySgrParams(params: string, current: RemoteColorState): RemoteColorState {
  if (!params) return { fg: false, bg: false }; // `\x1b[m` resets all attributes
  // Support both semicolon (`38;2;r;g;b`) and colon (`38:2::r:g:b`) SGR sub-parameters
  const tokens = params.split(";");
  let { fg, bg } = current;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.includes(":")) {
      const sub = tok.split(":");
      const head = Number(sub[0]);
      if (head === 38) fg = true;
      else if (head === 48) bg = true;
      else if (head === 0) {
        fg = false;
        bg = false;
      } else if (head === 39) fg = false;
      else if (head === 49) bg = false;
      continue;
    }
    const code = tok === "" ? 0 : Number(tok);
    if (Number.isNaN(code)) continue;
    if (code === 0) {
      fg = false;
      bg = false;
    } else if (code === 39) {
      fg = false;
    } else if (code === 49) {
      bg = false;
    } else if ((code >= 30 && code <= 37) || (code >= 90 && code <= 97)) {
      fg = true;
    } else if ((code >= 40 && code <= 47) || (code >= 100 && code <= 107)) {
      bg = true;
    } else if (code === 38) {
      fg = true;
      const nextCode = Number(tokens[i + 1]);
      if (nextCode === 5) i += 2;
      else if (nextCode === 2) i += 4;
    } else if (code === 48) {
      bg = true;
      const nextCode = Number(tokens[i + 1]);
      if (nextCode === 5) i += 2;
      else if (nextCode === 2) i += 4;
    }
  }
  return { fg, bg };
}

function hasAltScreenParam(params: string): boolean {
  if (!params.startsWith("?")) return false;
  const nums = params.slice(1).split(";");
  return nums.some((n) => n === "1049" || n === "1047" || n === "47");
}

const FLOOD_BYPASS_CHARS = 16 * 1024;

/**
 * Stateful VT/ANSI stream transformer (one instance per SSH session).
 */
export class TerminalSyntaxHighlighter {
  private decoder = new TextDecoder("utf-8", { fatal: false });
  private pendingEsc = "";
  private inAltScreen = false;
  private remoteColor: RemoteColorState = { fg: false, bg: false };
  private atLineStart = true;
  private prevChar = "";

  /**
   * Transforms an incoming SSH byte chunk into a string ready for `term.write()`.
   * When `enabled` is false, still tracks VT state cleanly while returning raw decoded text.
   */
  public process(chunk: Uint8Array, enabled: boolean): string {
    const text = this.decoder.decode(chunk, { stream: true });
    if (!text && !this.pendingEsc) return "";

    const input = this.pendingEsc + text;
    this.pendingEsc = "";

    let out = "";
    let plainStart = 0;
    let i = 0;
    const len = input.length;

    // Bypass heavy regex highlighting during high-throughput output bursts (e.g. `cat huge.log`)
    // while still tracking VT/ANSI state cleanly so alt-screen & colors stay accurate.
    const effectiveEnabled = enabled && input.length <= FLOOD_BYPASS_CHARS;

    const flushPlain = (end: number) => {
      if (end <= plainStart) return;
      const segment = input.slice(plainStart, end);
      const bypass =
        !effectiveEnabled ||
        this.inAltScreen ||
        this.remoteColor.fg ||
        this.remoteColor.bg;

      let pos = 0;
      while (pos < segment.length) {
        const code = segment.charCodeAt(pos);
        if (code < 0x20 || code === 0x7f) {
          out += segment[pos];
          if (code === 0x0a || code === 0x0d) {
            this.atLineStart = true;
            this.prevChar = "\n";
          } else if (code === 0x09) {
            this.atLineStart = false;
            this.prevChar = " ";
          } else if (code === 0x08 || code === 0x7f) {
            this.prevChar = "_";
          }
          pos++;
          continue;
        }

        let runEnd = pos + 1;
        while (runEnd < segment.length) {
          const nextCode = segment.charCodeAt(runEnd);
          if (nextCode < 0x20 || nextCode === 0x7f) break;
          runEnd++;
        }
        const run = segment.slice(pos, runEnd);
        out += bypass
          ? run
          : highlightPrintableRun(run, {
              atLineStart: this.atLineStart,
              afterWhitespace:
                this.prevChar === "" || /\s/.test(this.prevChar),
            });
        this.atLineStart = false;
        this.prevChar = run[run.length - 1] ?? "";
        pos = runEnd;
      }
    };

    while (i < len) {
      const ch = input.charCodeAt(i);
      if (ch !== 0x1b) {
        i++;
        continue;
      }

      // Flush plain text before ESC
      flushPlain(i);

      // Rewrite remote SGR-colored `user@host` shell prompts and NTFS/WSL `01;32m` `ls --color` filenames
      // into distinct non-conflicting categories while leaving TUIs, alt-screen, and logs untouched.
      if (effectiveEnabled && !this.inAltScreen && !this.remoteColor.fg && !this.remoteColor.bg) {
        const restSlice = input.slice(i);
        if (this.atLineStart) {
          const promptSgr =
            /^\x1b\[((?:0+;)*(?:0?1;)?)?(?:3[0-7]|9[0-7])m([a-zA-Z0-9._-]+)@([a-zA-Z0-9._-]+)\x1b\[(0*|39)m(?=$|[:\s\]$#>])/.exec(
              restSlice,
            );
          if (promptSgr) {
            const [fullMatch, attrPrefix = "", user, host, resetCode] = promptSgr;
            const endReset = resetCode === "39" ? FG_RESET : "\x1b[0m";
            const isBold = /(?:^|;)0?1;$/.test(attrPrefix);
            out += stylePromptIdentity(user, "@", host, endReset, isBold);
            this.atLineStart = false;
            this.prevChar = host[host.length - 1] ?? "";
            i += fullMatch.length;
            plainStart = i;
            continue;
          }
        }

        if (this.prevChar === "" || /[\s\r\n:]/.test(this.prevChar)) {
          const fileSgr =
            /^\x1b\[([0-9;]*)m([^\s\x1b\r\n/][^\s\x1b\r\n]{0,160})\x1b\[(0*|39)m(?=$|[\s\r\n\x1b/])/.exec(
              restSlice,
            );
          if (fileSgr) {
            const [fullMatch, sgrParams, token, resetCode] = fileSgr;
            const endReset = resetCode === "39" ? FG_RESET : "\x1b[0m";
            const rewritten = rewriteLsTokenSgr(sgrParams, token, endReset);
            if (rewritten !== null) {
              out += rewritten;
              this.atLineStart = false;
              this.prevChar = token[token.length - 1] ?? "";
              i += fullMatch.length;
              plainStart = i;
              continue;
            }
          }
        }
      }

      // ESC at very end of chunk -> buffer for next packet
      if (i + 1 >= len) {
        this.pendingEsc = input.slice(i);
        plainStart = len;
        break;
      }

      const next = input[i + 1];

      // CSI sequence: ESC [ <params> <final byte 0x40..0x7E>
      if (next === "[") {
        let j = i + 2;
        while (j < len) {
          const code = input.charCodeAt(j);
          if (code >= 0x40 && code <= 0x7e) break;
          j++;
        }
        if (j >= len) {
          // Incomplete CSI sequence split across packets
          if (len - i < 256) {
            this.pendingEsc = input.slice(i);
          } else {
            out += input.slice(i);
          }
          plainStart = len;
          break;
        }

        const seq = input.slice(i, j + 1);
        const finalByte = input[j];
        const params = input.slice(i + 2, j);

        // Track alternate screen enter/exit (`vim`, `htop`, `less`, `tmux`), including combined DECSET `?1049;1000h`
        if (finalByte === "h" && hasAltScreenParam(params)) {
          this.inAltScreen = true;
        } else if (finalByte === "l" && hasAltScreenParam(params)) {
          this.inAltScreen = false;
        } else if (finalByte === "m") {
          this.remoteColor = applySgrParams(params, this.remoteColor);
        } else if (finalByte === "H" || finalByte === "f") {
          const parts = params.split(";");
          const col = parts.length >= 2 ? parts[1] : "1";
          if (!col || col === "1") {
            this.atLineStart = true;
            this.prevChar = "\n";
          } else {
            this.atLineStart = false;
            this.prevChar = "_";
          }
        } else if (finalByte === "G") {
          if (!params || params === "1") {
            this.atLineStart = true;
            this.prevChar = "\n";
          } else {
            this.atLineStart = false;
            this.prevChar = "_";
          }
        } else if (finalByte === "C") {
          this.atLineStart = false;
          this.prevChar = " ";
        } else if (finalByte === "D" || finalByte === "P" || finalByte === "X" || finalByte === "K") {
          this.prevChar = "_";
        }

        out += seq;
        i = j + 1;
        plainStart = i;
        continue;
      }

      // OSC sequence: ESC ] ... (BEL or ESC \)
      if (next === "]") {
        let j = i + 2;
        let foundEnd = -1;
        while (j < len) {
          if (input.charCodeAt(j) === 0x07) {
            foundEnd = j + 1;
            break;
          }
          if (input.charCodeAt(j) === 0x1b && j + 1 < len && input[j + 1] === "\\") {
            foundEnd = j + 2;
            break;
          }
          j++;
        }
        if (foundEnd === -1) {
          if (len - i < 512) {
            this.pendingEsc = input.slice(i);
          } else {
            out += input.slice(i);
          }
          plainStart = len;
          break;
        }
        out += input.slice(i, foundEnd);
        i = foundEnd;
        plainStart = i;
        continue;
      }

      // DCS (ESC P), SOS (ESC X), PM (ESC ^), APC (ESC _) string sequences terminated by ST (ESC \)
      if (next === "P" || next === "X" || next === "^" || next === "_") {
        let j = i + 2;
        let foundEnd = -1;
        while (j < len) {
          if (input.charCodeAt(j) === 0x1b && j + 1 < len && input[j + 1] === "\\") {
            foundEnd = j + 2;
            break;
          }
          j++;
        }
        if (foundEnd === -1) {
          if (len - i < 1024) {
            this.pendingEsc = input.slice(i);
          } else {
            out += input.slice(i);
          }
          plainStart = len;
          break;
        }
        out += input.slice(i, foundEnd);
        i = foundEnd;
        plainStart = i;
        continue;
      }

      // 2-byte ESC sequence (e.g. ESC ( B, ESC =, ESC >)
      const seqLen = next === "(" || next === ")" ? 3 : 2;
      if (i + seqLen > len) {
        this.pendingEsc = input.slice(i);
        plainStart = len;
        break;
      }
      out += input.slice(i, i + seqLen);
      i += seqLen;
      plainStart = i;
    }

    flushPlain(len);
    return out;
  }

  public reset(): void {
    this.decoder = new TextDecoder("utf-8", { fatal: false });
    this.pendingEsc = "";
    this.inAltScreen = false;
    this.remoteColor = { fg: false, bg: false };
    this.atLineStart = true;
    this.prevChar = "";
  }
}
