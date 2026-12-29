import { afterEach, describe, expect, it } from "vitest";
import { useAppStore } from "../../store/useAppStore";
import { resolveSessionAuthSpec } from "../../store/useSessionStore";
import {
  MASKED_HOST,
  formatDisplayHostname,
  formatHostDisplayAddress,
  formatMaskedIp,
  formatSavedHostAddress,
  isHostIpRevealed,
  resolveHostIpKey,
} from "../hostDisplay";

afterEach(() => {
  useAppStore.setState(useAppStore.getInitialState());
});

describe("hostDisplay IP masking helpers", () => {
  it("masks hostnames and IPs as **** by default while preserving username and non-default ports", () => {
    expect(formatDisplayHostname("192.168.1.10", false)).toBe(MASKED_HOST);
    expect(formatDisplayHostname("2001:db8::1", true)).toBe("[2001:db8::1]");
    expect(
      formatHostDisplayAddress({
        username: "root",
        hostname: "54.248.112.42",
        port: 22,
        showIp: false,
        omitDefaultPort: true,
      }),
    ).toBe("root@****");
    expect(
      formatHostDisplayAddress({
        username: "ops",
        hostname: "54.248.112.42",
        port: 2222,
        showIp: false,
        omitDefaultPort: true,
      }),
    ).toBe("ops@****:2222");
    expect(
      formatSavedHostAddress(
        { username: "admin", hostname: "2001:db8::1", port: 22 },
        true,
        { compact: true },
      ),
    ).toBe("[2001:db8::1]");
    expect(
      formatSavedHostAddress(
        { username: "admin", hostname: "2001:db8::1", port: 22 },
        false,
        { compact: true },
      ),
    ).toBe("****");
    expect(formatMaskedIp("54.248.112.42", false)).toBe("****");
    expect(formatMaskedIp("54.248.112.42", true)).toBe("54.248.112.42");
    expect(formatMaskedIp("", false)).toBe("");
  });

  it("supports global toggle and per-host overrides in useAppStore defaulting to hidden", () => {
    expect(useAppStore.getState().hostIpsVisible).toBe(false);
    expect(isHostIpRevealed("h1", false, {})).toBe(false);

    useAppStore.getState().toggleHostIp("h1");
    let state = useAppStore.getState();
    expect(isHostIpRevealed("h1", state.hostIpsVisible, state.hostIpOverrides)).toBe(true);
    expect(isHostIpRevealed("h2", state.hostIpsVisible, state.hostIpOverrides)).toBe(false);

    useAppStore.getState().toggleAllHostIps();
    state = useAppStore.getState();
    expect(state.hostIpsVisible).toBe(true);
    expect(isHostIpRevealed("h1", state.hostIpsVisible, state.hostIpOverrides)).toBe(true);
    expect(isHostIpRevealed("h2", state.hostIpsVisible, state.hostIpOverrides)).toBe(true);

    useAppStore.getState().toggleHostIp("h2");
    state = useAppStore.getState();
    expect(isHostIpRevealed("h1", state.hostIpsVisible, state.hostIpOverrides)).toBe(true);
    expect(isHostIpRevealed("h2", state.hostIpsVisible, state.hostIpOverrides)).toBe(false);

    useAppStore.getState().toggleAllHostIps();
    state = useAppStore.getState();
    expect(state.hostIpsVisible).toBe(false);
    expect(state.hostIpOverrides).toEqual({});
    expect(resolveHostIpKey({ hostId: "h1", tabKey: "t1" })).toBe("h1");
    expect(resolveHostIpKey({ hostId: null, tabKey: "t1" })).toBe("t1");
  });
});

describe("resolveSessionAuthSpec", () => {
  it("never lets stale savedHost keys or identity files bleed over explicit request overrides", () => {
    const savedKeyHost = {
      authType: "key" as const,
      hasPassword: false,
      keyId: "old-key",
      identityFile: null,
    };

    expect(
      resolveSessionAuthSpec(
        { authType: "key", keyId: "new-key" },
        savedKeyHost,
      ),
    ).toEqual({
      effectiveAuth: "key",
      keyId: "new-key",
      identityFile: null,
      canAutoReconnect: true,
    });

    expect(
      resolveSessionAuthSpec({ authType: "key", keyId: "" }, savedKeyHost),
    ).toEqual({
      effectiveAuth: "key",
      keyId: null,
      identityFile: null,
      canAutoReconnect: false,
    });

    expect(
      resolveSessionAuthSpec(
        { authType: "password", password: "temp-password" },
        savedKeyHost,
      ),
    ).toEqual({
      effectiveAuth: "password",
      keyId: null,
      identityFile: null,
      canAutoReconnect: false,
    });

    const savedLocalHost = {
      authType: "localSsh" as const,
      hasPassword: false,
      keyId: null,
      identityFile: "/old/id_rsa",
    };

    expect(
      resolveSessionAuthSpec(
        { authType: "localSsh", identityFile: "" },
        savedLocalHost,
      ),
    ).toEqual({
      effectiveAuth: "localSsh",
      keyId: null,
      identityFile: null,
      canAutoReconnect: true,
    });

    expect(
      resolveSessionAuthSpec({ authType: "localSsh" }, savedLocalHost),
    ).toEqual({
      effectiveAuth: "localSsh",
      keyId: null,
      identityFile: "/old/id_rsa",
      canAutoReconnect: true,
    });
  });

  it("does not treat a host saved with password auth as auto-reconnectable if user switched auth type", () => {
    const savedPwdHost = {
      authType: "password" as const,
      hasPassword: true,
      keyId: null,
      identityFile: null,
    };

    expect(
      resolveSessionAuthSpec({ authType: "key", keyId: "" }, savedPwdHost),
    ).toEqual({
      effectiveAuth: "key",
      keyId: null,
      identityFile: null,
      canAutoReconnect: false,
    });
  });
});
