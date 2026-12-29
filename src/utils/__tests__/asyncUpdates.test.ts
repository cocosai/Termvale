import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as bridge from "../../services/bridge";
import { useAppStore } from "../../store/useAppStore";
import { useLogStore } from "../../store/useLogStore";
import { useSessionStore } from "../../store/useSessionStore";
import { useSftpStore } from "../../store/useSftpStore";
import type { DirListing, LogEntry } from "../../types/api";

const sftp = useSftpStore.getState;
const logs = useLogStore.getState;
const ssh = useSessionStore.getState;
const dir = (path: string): DirListing => ({ path, parent: "/", entries: [] });
const entry = (id: string): LogEntry => ({
  id, timestamp: "2026-12-17", level: "info", category: "system",
  sessionId: null, message: id, details: null,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

beforeEach(() => {
  vi.spyOn(bridge, "isTauriRuntime").mockReturnValue(true);
});

afterEach(async () => {
  for (const session of ssh().sessions) await ssh().closeSession(session.id);
  for (const id of ["a", "b"]) sftp().clearSession(id);
  useAppStore.setState(useAppStore.getInitialState());
  useLogStore.setState(useLogStore.getInitialState());
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("SFTP navigation", () => {
  it("caches late results without switching back to the previous server", async () => {
    const slow = deferred<DirListing>();
    vi.spyOn(bridge.apiBridge, "listRemoteDir")
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce(dir("/b"));
    const first = sftp().loadRemoteDir("a", "/a");
    await sftp().loadRemoteDir("b", "/b");
    slow.resolve(dir("/a"));
    await first;
    expect(sftp().targetSessionId).toBe("b");
    expect(sftp().remoteDir?.path).toBe("/b");
    expect(sftp().remoteDirsBySession.a.path).toBe("/a");
  });

  it("does not show the old server's files while the next server is loading", async () => {
    vi.spyOn(bridge.apiBridge, "listRemoteDir").mockResolvedValueOnce(dir("/a"))
      .mockResolvedValueOnce(dir("/b"));
    await sftp().loadRemoteDir("a");
    const next = sftp().loadRemoteDir("b");
    const during = sftp().remoteDir;
    await next;
    expect(during).toBeNull();
  });

  it("keeps navigation ahead of a refresh triggered by a completed transfer", async () => {
    const slow = deferred<DirListing>();
    vi.spyOn(bridge.apiBridge, "listRemoteDir").mockResolvedValueOnce(dir("/old"))
      .mockReturnValueOnce(slow.promise).mockResolvedValueOnce(dir("/old"));
    await sftp().loadRemoteDir("a", "/old");
    const next = sftp().loadRemoteDir("a", "/new");
    await sftp().loadRemoteDir("a", "/old", { force: true, background: true });
    slow.resolve(dir("/new"));
    await next;
    expect(sftp().remoteDir?.path).toBe("/new");
    await sftp().loadRemoteDir("a", "/old", { force: true, background: true });
    expect(sftp().remoteDir?.path).toBe("/new");
  });
});

describe("log updates", () => {
  it("ignores a stale response after clearing the log", async () => {
    const pending = deferred<LogEntry[]>();
    vi.spyOn(bridge.apiBridge, "listLogs").mockReturnValueOnce(pending.promise);
    vi.spyOn(bridge.apiBridge, "clearLogs").mockResolvedValue(undefined);
    const load = logs().loadLogs();
    await logs().clearLogs();
    pending.resolve([entry("old")]);
    await load;
    expect(logs().logs).toEqual([]);
    expect(logs().loading).toBe(false);
  });

  it("preserves live entries received during a refresh without duplicates", async () => {
    const pending = deferred<LogEntry[]>();
    vi.spyOn(bridge.apiBridge, "listLogs").mockReturnValueOnce(pending.promise);
    const load = logs().loadLogs();
    logs().appendLiveEntry(entry("both"));
    logs().appendLiveEntry(entry("live"));
    pending.resolve([entry("old"), entry("both")]);
    await load;
    expect(logs().logs.map(e => e.id)).toEqual(["old", "both", "live"]);
  });
});

describe("reconnect scheduling", () => {
  async function disconnectedSession() {
    vi.useFakeTimers();
    useAppStore.setState(s => ({ settings: { ...s.settings, autoReconnect: true } }));
    vi.spyOn(bridge.apiBridge, "disconnectSsh").mockResolvedValue(undefined);
    const connect = vi.spyOn(bridge.apiBridge, "connectSsh").mockResolvedValue({
      sessionId: "a", hostId: null, hostname: "demo", label: "demo", port: 22,
      username: "demo", connectedAt: new Date().toISOString(),
    });
    await ssh().connect({ authType: "localSsh", cols: 80, rows: 24 }, "demo", { focusTab: false });
    const emit = connect.mock.calls[0][1];
    emit({ event: "error", data: { message: "offline" } });
    expect(ssh().sessions[0].reconnectAttempt).toBe(1);
    return { emit, connect };
  }

  it("counts the error and close for a single disconnect only once", async () => {
    const { emit } = await disconnectedSession();
    emit({ event: "closed", data: { reason: "closed" } });
    expect(ssh().sessions[0].reconnectAttempt).toBe(1);
  });

  it("respects disabling reconnect during the wait", async () => {
    const { connect } = await disconnectedSession();
    useAppStore.setState(s => ({ settings: { ...s.settings, autoReconnect: false } }));
    await vi.advanceTimersByTimeAsync(3000);
    expect(connect).toHaveBeenCalledTimes(1);
    expect(ssh().sessions[0].reconnectAttempt).toBe(0);
  });
});
