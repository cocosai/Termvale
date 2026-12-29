import { afterEach, describe, expect, it, vi } from "vitest";
import { apiBridge } from "../../services/bridge";
import { useMonitorStore } from "../../store/useMonitorStore";
import { useSessionStore } from "../../store/useSessionStore";
import { buildDemoMonitorTelemetry } from "../demoHosts";
import type { SessionStreamEvent } from "../../types/api";

afterEach(() => {
  vi.restoreAllMocks();
  useSessionStore.setState(useSessionStore.getInitialState());
  useMonitorStore.setState(useMonitorStore.getInitialState());
});

describe("session tools", () => {
  it("stops broadcast when a recipient disconnects and never enrolls new sessions", async () => {
    const events = new Map<string, (event: SessionStreamEvent) => void>();
    vi.spyOn(apiBridge, "connectSsh").mockImplementation(
      async (req, onEvent) => {
        const hostname = req.hostname!;
        events.set(hostname, onEvent);
        return {
          sessionId: hostname,
          hostId: null,
          hostname,
          label: hostname,
          port: 22,
          username: "test",
          connectedAt: new Date().toISOString(),
        };
      },
    );
    const state = useSessionStore.getState;
    const connect = (hostname: string) =>
      state().connect({ hostname, cols: 80, rows: 24 }, hostname, {
        focusTab: false,
      });
    await connect("first");
    await connect("second");
    await connect("third");
    const [first, second, third] = state().sessions;
    state().moveTab(third.tabKey, first.tabKey);
    expect(state().sessions).toEqual([third, first, second]);
    state().moveTab(first.tabKey, "already-closed");
    expect(state().sessions).toEqual([third, first, second]);
    state().moveTab(third.tabKey, second.tabKey);
    expect(state().sessions).toEqual([first, second, third]);
    state().setBroadcastIds(["first", "first"]);
    expect(state().broadcastIds).toEqual([]);
    state().setBroadcastIds(["first", "second"]);
    expect(state().broadcastIds).toEqual(["first", "second"]);
    events.get("second")!({ event: "closed", data: { reason: "test" } });
    expect(state().broadcastIds).toEqual([]);
    state().setBroadcastIds(["first", "second"]);
    expect(state().broadcastIds).toEqual([]);
    state().setBroadcastIds(["first", "third"]);
    await connect("fourth");
    expect(state().broadcastIds).toEqual([]);
    vi.spyOn(apiBridge, "disconnectSsh").mockResolvedValue(undefined);
    for (const s of state().sessions) await state().closeSession(s.id);
  });

  it("keeps charts but discards stale IP and process data on reconnect", () => {
    useMonitorStore.setState({
      targetSessionId: "old",
      bySession: {
        old: {
          latest: buildDemoMonitorTelemetry(),
          cpu: [9],
          mem: [],
          netRx: [],
          netTx: [],
          timestamps: [1],
          error: "old",
        },
      },
    });
    useMonitorStore.getState().remapSession("old", "new");
    const state = useMonitorStore.getState();
    expect(state.targetSessionId).toBe("new");
    expect(state.bySession.old).toBeUndefined();
    expect(state.bySession.new).toMatchObject({
      cpu: [9],
      latest: null,
      error: null,
    });
  });
});
