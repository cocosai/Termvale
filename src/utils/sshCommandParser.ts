export interface ParsedSshCommand {
  hostname?: string;
  port?: number;
  username?: string;
  password?: string;
  keyHint?: string;
  suggestedName?: string;
}

/**
 * Tokenizes a shell-like command line while respecting single/double quotes.
 */
function tokenize(raw: string): string[] {
  const tokens: string[] = [];
  let cur = "";
  let quote: "'" | '"' | null = null;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else if (ch === "\\" && quote === '"' && i + 1 < raw.length) {
        cur += raw[++i];
      } else {
        cur += ch;
      }
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (cur.length > 0) {
        tokens.push(cur);
        cur = "";
      }
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0) tokens.push(cur);
  return tokens;
}

function parseDestinationToken(token: string): {
  username?: string;
  hostname?: string;
  port?: number;
} {
  let clean = token.trim();
  if (!clean) return {};

  // Handle ssh://user@host:port URI format
  if (/^ssh:\/\//i.test(clean)) {
    try {
      const url = new URL(clean);
      const port = url.port ? parseInt(url.port, 10) : undefined;
      return {
        username: url.username ? decodeURIComponent(url.username) : undefined,
        hostname: url.hostname || undefined,
        port: port && port > 0 && port <= 65535 ? port : undefined,
      };
    } catch {
      clean = clean.replace(/^ssh:\/\//i, "");
    }
  }

  let username: string | undefined;
  let hostPart = clean;

  const atIdx = clean.lastIndexOf("@");
  if (atIdx > 0) {
    username = clean.slice(0, atIdx).trim() || undefined;
    hostPart = clean.slice(atIdx + 1).trim();
  }

  // Handle IPv6 bracket notation [::1]:2222
  if (hostPart.startsWith("[")) {
    const closeBracket = hostPart.indexOf("]");
    if (closeBracket > 1) {
      const hostname = hostPart.slice(1, closeBracket);
      const rest = hostPart.slice(closeBracket + 1);
      let port: number | undefined;
      if (rest.startsWith(":")) {
        const p = parseInt(rest.slice(1), 10);
        if (!Number.isNaN(p) && p > 0 && p <= 65535) port = p;
      }
      return { username, hostname, port };
    }
  }

  // Handle host:port (ensure we don't split raw IPv6 addresses with multiple colons)
  let hostname = hostPart;
  let port: number | undefined;
  const firstColon = hostPart.indexOf(":");
  const lastColon = hostPart.lastIndexOf(":");
  if (firstColon !== -1 && firstColon === lastColon) {
    const maybePort = parseInt(hostPart.slice(lastColon + 1), 10);
    if (!Number.isNaN(maybePort) && maybePort > 0 && maybePort <= 65535) {
      hostname = hostPart.slice(0, lastColon);
      port = maybePort;
    }
  }

  return {
    username,
    hostname: hostname || undefined,
    port,
  };
}

/**
 * Parses full SSH commands or connection strings pasted by users into structured form fields.
 *
 * Supported examples:
 * - `ssh root@192.168.1.10`
 * - `ssh -p 2222 ubuntu@10.0.0.5`
 * - `ssh -p2222 -i ~/.ssh/prod_ed25519 admin@server.dev`
 * - `ssh -l deploy -p 2200 203.0.113.10`
 * - `sshpass -p 'secret' ssh -p 2222 root@10.0.0.8`
 * - `ssh://ubuntu@192.168.1.5:2222`
 * - `root@192.168.1.10:2222`
 */
export function parseSshCommand(input: string): ParsedSshCommand | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const tokens = tokenize(trimmed);
  if (tokens.length === 0) return null;

  const result: ParsedSshCommand = {};
  let i = 0;

  // Optional `sshpass -p <password>` prefix
  if (tokens[0].toLowerCase() === "sshpass") {
    i = 1;
    while (i < tokens.length && tokens[i].toLowerCase() !== "ssh") {
      const tok = tokens[i];
      if (tok === "-p" && i + 1 < tokens.length) {
        result.password = tokens[i + 1];
        i += 2;
      } else if (tok.startsWith("-p") && tok.length > 2) {
        result.password = tok.slice(2);
        i += 1;
      } else {
        i += 1;
      }
    }
  }

  if (i < tokens.length && tokens[i].toLowerCase() === "ssh") {
    i += 1;
  }

  // Flags that take a following argument in OpenSSH
  const flagsWithArg = new Set([
    "-b",
    "-c",
    "-D",
    "-E",
    "-e",
    "-F",
    "-I",
    "-J",
    "-L",
    "-m",
    "-O",
    "-o",
    "-Q",
    "-R",
    "-S",
    "-W",
    "-w",
  ]);

  let destination: string | undefined;

  while (i < tokens.length) {
    const tok = tokens[i];
    if (tok === "-p" && i + 1 < tokens.length) {
      const p = parseInt(tokens[i + 1], 10);
      if (!Number.isNaN(p) && p > 0 && p <= 65535) result.port = p;
      i += 2;
    } else if (/^-p\d+$/.test(tok)) {
      const p = parseInt(tok.slice(2), 10);
      if (!Number.isNaN(p) && p > 0 && p <= 65535) result.port = p;
      i += 1;
    } else if (tok === "-l" && i + 1 < tokens.length) {
      result.username = tokens[i + 1];
      i += 2;
    } else if (tok.startsWith("-l") && tok.length > 2) {
      result.username = tok.slice(2);
      i += 1;
    } else if (tok === "-i" && i + 1 < tokens.length) {
      result.keyHint = tokens[i + 1];
      i += 2;
    } else if (tok.startsWith("-i") && tok.length > 2) {
      result.keyHint = tok.slice(2);
      i += 1;
    } else if (flagsWithArg.has(tok) && i + 1 < tokens.length) {
      i += 2;
    } else if (tok.startsWith("-")) {
      i += 1;
    } else if (!destination) {
      destination = tok;
      i += 1;
    } else {
      // Remaining tokens are remote command args; stop scanning
      break;
    }
  }

  if (destination) {
    const dest = parseDestinationToken(destination);
    if (dest.hostname) result.hostname = dest.hostname;
    if (dest.username && !result.username) result.username = dest.username;
    if (dest.port && !result.port) result.port = dest.port;
  }

  if (!result.hostname) return null;

  result.suggestedName = result.hostname;
  return result;
}

/**
 * Returns true if a pasted string looks like an SSH command or `user@host[:port]` string
 * rather than a plain IP/hostname.
 */
export function looksLikeSshCommand(input: string): boolean {
  const s = input.trim();
  return (
    /^(ssh|sshpass)\s+/i.test(s) ||
    /^ssh:\/\//i.test(s) ||
    s.includes("@") ||
    (/\s/.test(s) && /-[pli]\b/.test(s)) ||
    /^[^:\s]+:\d{1,5}$/.test(s)
  );
}
