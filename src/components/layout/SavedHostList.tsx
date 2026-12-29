import React, { useId, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Search, Server } from "lucide-react";
import { getDictionary } from "../../i18n";
import { useAppStore } from "../../store/useAppStore";
import { useHostStore } from "../../store/useHostStore";
import { useSessionStore } from "../../store/useSessionStore";
import type { HostProfile } from "../../types/api";
import { hostMatchesQuery } from "../../utils/hostBadges";
import {
  formatSavedHostAddress,
  isHostIpRevealed,
} from "../../utils/hostDisplay";
import { HostIpToggle } from "../common/HostIpToggle";
import { startGuidedConnect } from "../hosts/ConnectFlowModal";

type Props = { variant: "sidebar" | "picker" };

export const SavedHostList: React.FC<Props> = ({ variant }) => {
  const compact = variant === "sidebar";
  const locale = useAppStore((s) => s.settings.locale);
  const t = getDictionary(locale);
  const isZh = locale === "zh-CN";
  const hostIpsVisible = useAppStore((s) => s.hostIpsVisible);
  const hostIpOverrides = useAppStore((s) => s.hostIpOverrides);
  const toggleAllHostIps = useAppStore((s) => s.toggleAllHostIps);
  const activeTab = useAppStore((s) => s.activeTab);
  const sessions = useSessionStore((s) => s.sessions);
  const hosts = useHostStore((s) => s.hosts);
  const loading = useHostStore((s) => s.loading);
  const failed = useHostStore((s) => s.loadFailed);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const listId = useId();
  const list = useRef<HTMLDivElement>(null);
  const matches = useMemo(
    () =>
      hosts
        .filter((host) => hostMatchesQuery(host, query))
        .sort(
          (a, b) =>
            (b.lastConnectedAt ?? "").localeCompare(a.lastConnectedAt ?? "") ||
            b.updatedAt.localeCompare(a.updatedAt),
        ),
    [hosts, query],
  );
  const selected = Math.min(cursor, matches.length - 1);
  const connected = useMemo(() => {
    const tabs = new Map<string, string>();
    for (const session of sessions) {
      if (!session.hostId || session.status !== "connected") continue;
      if (tabs.get(session.hostId) !== activeTab)
        tabs.set(session.hostId, session.id);
    }
    return tabs;
  }, [sessions, activeTab]);

  const choose = (host: HostProfile) => {
    const app = useAppStore.getState();
    if (!compact) app.setSessionPickerOpen(false);
    const tab = connected.get(host.id);
    if (compact && tab) {
      if (app.activeTab === tab) {
        const state = useSessionStore.getState();
        const primary = state.sessions.find((session) => session.id === tab);
        if (primary && primary.tabKey !== state.focusedTabKey) {
          state.setFocusedTabKey(primary.tabKey);
        } else {
          window.dispatchEvent(new CustomEvent("aether-terminal-focus"));
        }
      } else {
        app.focusSessionTab(tab);
      }
      return;
    }
    startGuidedConnect({ host, purpose: "terminal" });
  };

  const navigate = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || !matches.length) return;
    if (event.key === "Enter") {
      event.preventDefault();
      if (!event.repeat) choose(matches[selected]);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const delta = event.key === "ArrowDown" ? 1 : -1;
    const next = (selected + delta + matches.length) % matches.length;
    setCursor(next);
    list.current?.children[next]?.scrollIntoView({ block: "nearest" });
  };

  if (compact && !hosts.length && !failed && !loading) return null;

  return (
    <section
      aria-label={t.titlebar.savedHosts}
      className={`flex flex-col min-h-0 ${compact ? "mt-3 pt-2 flex-1 border-t border-[var(--border-subtle)]" : "p-2"}`}
    >
      <div className="flex items-center justify-between gap-2 px-2 py-1 text-xs font-medium shrink-0">
        {t.titlebar.savedHosts}
        <span className="flex items-center gap-1.5">
          {hosts.length > 0 && (
            <HostIpToggle
              visible={hostIpsVisible}
              onToggle={toggleAllHostIps}
              size={12.5}
              title={
                hostIpsVisible
                  ? isZh
                    ? "隐藏所有主机 IP"
                    : "Hide all host IPs"
                  : isZh
                    ? "显示所有主机 IP"
                    : "Show all host IPs"
              }
            />
          )}
          <span className="font-mono text-[11px] text-[var(--text-muted)]">
            {query ? `${matches.length} / ` : ""}
            {hosts.length}
          </span>
        </span>
      </div>
      <div className="relative mx-1 my-1.5 shrink-0">
        <span
          className="aether-input-icon left-2 text-[var(--text-muted)]"
          aria-hidden="true"
        >
          <Search size={14} />
        </span>
        <input
          type="search"
          role="combobox"
          aria-label={t.hosts.searchPlaceholder}
          aria-expanded
          aria-autocomplete="list"
          aria-controls={listId}
          aria-activedescendant={
            selected >= 0 ? `${listId}-${selected}` : undefined
          }
          placeholder={compact ? t.common.search : t.hosts.searchPlaceholder}
          className="aether-input py-1.5 pl-7 pr-2 text-xs rounded-[7px]"
          value={query}
          onKeyDown={navigate}
          onChange={(event) => {
            setQuery(event.target.value);
            setCursor(0);
            list.current?.scrollTo(0, 0);
          }}
        />
      </div>
      {failed && (
        <div
          role="alert"
          className="flex items-center justify-center gap-2 py-2 text-xs text-[var(--status-danger)]"
        >
          {t.titlebar.loadFailed}
          <button
            type="button"
            className="underline cursor-pointer"
            onClick={() => void useHostStore.getState().loadHosts()}
          >
            {t.common.refresh}
          </button>
        </div>
      )}
      <div
        ref={list}
        id={listId}
        role="listbox"
        aria-label={t.titlebar.savedHosts}
        className="min-h-0 overflow-y-auto overscroll-contain"
      >
        {matches.map((host, index) => {
          const tab = connected.get(host.id);
          const current = compact && tab === activeTab;
          const action =
            compact && tab ? t.titlebar.switchToTab : t.titlebar.newTab;
          const ipVisible = isHostIpRevealed(
            host.id,
            hostIpsVisible,
            hostIpOverrides,
          );
          const address = formatSavedHostAddress(host, ipVisible);
          const shortAddress = formatSavedHostAddress(host, ipVisible, {
            compact: true,
          });
          return (
            <button
              type="button"
              role="option"
              tabIndex={-1}
              id={`${listId}-${index}`}
              key={host.id}
              title={`${action} · ${host.name}\n${address}`}
              aria-selected={index === selected}
              onClick={() => choose(host)}
              className={`group flex w-full items-center gap-2 rounded-[7px] px-2 py-1.5 text-left cursor-pointer transition-colors hover:bg-[var(--bg-surface-hover)]
                ${current || (!compact && index === selected) ? "bg-[var(--accent-soft)]" : ""}
                ${compact && index === selected ? "in-[section:focus-within]:bg-[var(--bg-surface-hover)]" : ""}`}
            >
              <Server
                size={14}
                className="shrink-0"
                style={{ color: host.color || "var(--text-secondary)" }}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium">
                  {host.name || host.hostname}
                </span>
                <span className="block truncate text-[11px] font-mono text-[var(--text-muted)]">
                  {compact ? shortAddress : address}
                </span>
              </span>
              {!compact && host.group && (
                <span className="max-w-[24%] truncate text-[11px] text-[var(--text-secondary)]">
                  {host.group}
                </span>
              )}
              {tab ? (
                <span
                  className="size-1.5 shrink-0 rounded-full bg-[var(--status-success)]"
                  aria-label={t.common.connected}
                  role="img"
                />
              ) : (
                <ArrowUpRight
                  size={13}
                  className="shrink-0 opacity-0 group-hover:opacity-100 text-[var(--text-muted)]"
                />
              )}
            </button>
          );
        })}
      </div>
      {!matches.length && !failed && (
        <p
          role="status"
          className="py-5 text-center text-xs text-[var(--text-muted)]"
        >
          {loading
            ? t.common.loading
            : hosts.length
              ? t.titlebar.noMatches
              : t.hosts.emptyTitle}
        </p>
      )}
    </section>
  );
};
