import React, { useEffect, useState } from "react";
import { KeyRound, Laptop, Lock, Network, Trash2 } from "lucide-react";
import { getDictionary } from "../../i18n";
import { isDesktopRuntime } from "../../services/bridge";
import { useAppStore } from "../../store/useAppStore";
import { useHostStore } from "../../store/useHostStore";
import { useKeyStore } from "../../store/useKeyStore";
import type { AuthType, HostProfile, ProxyType } from "../../types/api";
import { detectHostBadges } from "../../utils/hostBadges";
import {
  formatHostDisplayAddress,
  isHostIpRevealed,
} from "../../utils/hostDisplay";
import {
  looksLikeSshCommand,
  parseSshCommand,
  type ParsedSshCommand,
} from "../../utils/sshCommandParser";
import { OsLogo, ProviderLogo } from "../common/BrandIcons";
import { GlassSelect } from "../common/GlassControls";
import { Modal } from "../common/Modal";
import { InlineKeyPicker, LocalSshIdentityPicker } from "../keys/InlineKeyPicker";
import { SshCommandFillBar } from "./SshCommandFillBar";

const HOST_COLORS = [
  "#6c72ff",
  "#38bdf8",
  "#22c55e",
  "#f59e0b",
  "#f43f5e",
  "#a78bfa",
  "#14b8a6",
];

interface HostFormModalProps {
  open: boolean;
  editing: HostProfile | null;
  onClose: () => void;
}

export const HostFormModal: React.FC<HostFormModalProps> = ({
  open,
  editing,
  onClose,
}) => {
  const locale = useAppStore((s) => s.settings.locale);
  const hostIpsVisible = useAppStore((s) => s.hostIpsVisible);
  const hostIpOverrides = useAppStore((s) => s.hostIpOverrides);
  const defaultPort = useAppStore((s) => s.settings.defaultPort);
  const defaultKeepaliveSecs = useAppStore((s) => s.settings.defaultKeepaliveSecs);
  const pushToast = useAppStore((s) => s.pushToast);
  const hosts = useHostStore((s) => s.hosts);
  const upsertHost = useHostStore((s) => s.upsertHost);
  const keys = useKeyStore((s) => s.keys);

  const t = getDictionary(locale);
  const isZh = locale === "zh-CN";

  const [name, setName] = useState("");
  const [hostname, setHostname] = useState("");
  const [portDraft, setPortDraft] = useState("22");
  const [username, setUsername] = useState("root");
  const [authType, setAuthType] = useState<AuthType>("password");
  const [password, setPassword] = useState("");
  const [clearPassword, setClearPassword] = useState(false);
  const [keyId, setKeyId] = useState("");
  const [identityFile, setIdentityFile] = useState("");
  const [proxyType, setProxyType] = useState<ProxyType>("none");
  const [jumpHostId, setJumpHostId] = useState("");
  const [proxyHost, setProxyHost] = useState("");
  const [proxyPortDraft, setProxyPortDraft] = useState("1080");
  const [proxyUsername, setProxyUsername] = useState("");
  const [proxyPassword, setProxyPassword] = useState("");
  const [clearProxyPassword, setClearProxyPassword] = useState(false);
  const [group, setGroup] = useState("General");
  const [tags, setTags] = useState("");
  const [keepaliveDraft, setKeepaliveDraft] = useState("30");
  const [color, setColor] = useState(HOST_COLORS[0]);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  // IMPORTANT: Never depend on `keys` here — adding a key inline must NOT reset the form!
  useEffect(() => {
    if (!open) return;
    if (editing) {
      setName(editing.name);
      setHostname(editing.hostname);
      setPortDraft(String(editing.port));
      setUsername(editing.username);
      setAuthType(editing.authType);
      setPassword("");
      setClearPassword(false);
      setKeyId(editing.keyId ?? "");
      setIdentityFile(editing.identityFile ?? "");
      setProxyType(editing.proxy?.proxyType ?? "none");
      setJumpHostId(editing.proxy?.jumpHostId ?? "");
      setProxyHost(editing.proxy?.host ?? "");
      setProxyPortDraft(
        String(
          editing.proxy?.port ?? (editing.proxy?.proxyType === "http" ? 8080 : 1080),
        ),
      );
      setProxyUsername(editing.proxy?.username ?? "");
      setProxyPassword("");
      setClearProxyPassword(false);
      setGroup(editing.group);
      setTags(editing.tags.join(", "));
      setKeepaliveDraft(String(editing.keepaliveSecs));
      setColor(editing.color || HOST_COLORS[0]);
      setNotes(editing.notes);
    } else {
      const initialKeys = useKeyStore.getState().keys;
      setName("");
      setHostname("");
      setPortDraft(String(defaultPort));
      setUsername("root");
      setAuthType(initialKeys.length > 0 ? "key" : "password");
      setPassword("");
      setClearPassword(false);
      setKeyId(initialKeys[0]?.id ?? "");
      setIdentityFile("");
      setProxyType("none");
      setJumpHostId("");
      setProxyHost("");
      setProxyPortDraft("1080");
      setProxyUsername("");
      setProxyPassword("");
      setClearProxyPassword(false);
      setGroup("General");
      setTags("");
      setKeepaliveDraft(String(defaultKeepaliveSecs));
      setColor(HOST_COLORS[0]);
      setNotes("");
    }
  }, [open, editing, defaultPort, defaultKeepaliveSecs]);

  const applyParsed = (parsed: ParsedSshCommand) => {
    if (parsed.hostname) setHostname(parsed.hostname);
    if (parsed.port) setPortDraft(String(parsed.port));
    if (parsed.username) setUsername(parsed.username);
    if (parsed.password) {
      setAuthType("password");
      setPassword(parsed.password);
    }
    if (!name.trim() && parsed.suggestedName) {
      setName(parsed.suggestedName);
    }
    if (parsed.keyHint) {
      const hintBase = parsed.keyHint.split(/[\\/]/).pop()?.toLowerCase() ?? "";
      const matched = hintBase
        ? keys.find((k) => k.name.toLowerCase().includes(hintBase))
        : undefined;
      if (matched) {
        setAuthType("key");
        setKeyId(matched.id);
      } else {
        setAuthType("localSsh");
        setIdentityFile(parsed.keyHint);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedPort = Number.parseInt(portDraft.trim(), 10);
    const cleanPort =
      Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535
        ? parsedPort
        : 22;
    const parsedProxyPort = Number.parseInt(proxyPortDraft.trim(), 10);
    const cleanProxyPort =
      Number.isInteger(parsedProxyPort) && parsedProxyPort >= 1 && parsedProxyPort <= 65535
        ? parsedProxyPort
        : proxyType === "http"
          ? 8080
          : 1080;
    const parsedKeepalive = Number.parseInt(keepaliveDraft.trim(), 10);
    // Explicitly preserve 0 (disable keepalive) instead of coercing via `|| 30`!
    const cleanKeepalive =
      Number.isInteger(parsedKeepalive) && parsedKeepalive >= 0
        ? Math.min(600, parsedKeepalive)
        : 30;

    setSaving(true);
    try {
      await upsertHost({
        id: editing?.id ?? null,
        name: name.trim() || hostname.trim(),
        hostname: hostname.trim(),
        port: cleanPort,
        username: username.trim(),
        authType,
        password: authType === "password" && password ? password : null,
        clearPassword: authType === "password" && clearPassword,
        keyId: authType === "key" ? keyId || null : null,
        identityFile: authType === "localSsh" ? identityFile || null : null,
        proxy:
          proxyType === "none"
            ? { proxyType: "none" }
            : {
                proxyType,
                jumpHostId: proxyType === "jumpHost" ? jumpHostId || null : null,
                host:
                  proxyType === "socks5" || proxyType === "http"
                    ? proxyHost.trim() || null
                    : null,
                port:
                  proxyType === "socks5" || proxyType === "http"
                    ? cleanProxyPort
                    : null,
                username:
                  proxyType === "socks5" || proxyType === "http"
                    ? proxyUsername.trim() || null
                    : null,
                password:
                  (proxyType === "socks5" || proxyType === "http") && proxyPassword
                    ? proxyPassword
                    : null,
                clearPassword:
                  (proxyType === "socks5" || proxyType === "http") &&
                  clearProxyPassword,
              },
        group: group.trim() || "General",
        tags: tags
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean),
        color,
        keepaliveSecs: cleanKeepalive,
        notes: notes.trim(),
      });
      onClose();
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setSaving(false);
    }
  };

  const liveBadges = detectHostBadges({
    name,
    group,
    hostname,
    username,
    tags: tags
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    notes,
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? t.hosts.form.editTitle : t.hosts.form.createTitle}
      maxWidth={560}
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        {!editing && <SshCommandFillBar onApply={applyParsed} />}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              className="block text-[12px] font-medium mb-1"
              style={{ color: "var(--text-secondary)" }}
            >
              {t.hosts.form.name}
            </label>
            <input
              autoFocus
              required
              className="aether-input"
              placeholder={t.hosts.form.namePlaceholder}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div>
            <label
              className="block text-[12px] font-medium mb-1"
              style={{ color: "var(--text-secondary)" }}
            >
              {t.hosts.form.group}
            </label>
            <input
              className="aether-input"
              placeholder={t.hosts.form.groupPlaceholder}
              value={group}
              onChange={(e) => setGroup(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-[1fr_100px] gap-3">
          <div>
            <label
              className="block text-[12px] font-medium mb-1"
              style={{ color: "var(--text-secondary)" }}
            >
              {t.hosts.form.hostname}
            </label>
            <input
              required
              className="aether-input font-mono"
              placeholder={t.hosts.form.hostnamePlaceholder}
              value={hostname}
              onChange={(e) => setHostname(e.target.value)}
              onPaste={(e) => {
                const pasted = e.clipboardData.getData("text");
                if (looksLikeSshCommand(pasted)) {
                  const parsed = parseSshCommand(pasted);
                  if (parsed) {
                    e.preventDefault();
                    applyParsed(parsed);
                  }
                }
              }}
            />
          </div>
          <div>
            <label
              className="block text-[12px] font-medium mb-1"
              style={{ color: "var(--text-secondary)" }}
            >
              {t.hosts.form.port}
            </label>
            <input
              type="number"
              min={1}
              max={65535}
              required
              className="aether-input font-mono"
              value={portDraft}
              onChange={(e) => setPortDraft(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              className="block text-[12px] font-medium mb-1"
              style={{ color: "var(--text-secondary)" }}
            >
              {t.hosts.form.username}
            </label>
            <input
              className="aether-input font-mono"
              placeholder={
                isZh
                  ? "可留空（连接时将引导填写）"
                  : "Optional (prompted on connect)"
              }
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>
          <div>
            <label
              className="block text-[12px] font-medium mb-1"
              style={{ color: "var(--text-secondary)" }}
            >
              {t.hosts.form.keepalive}
            </label>
            <input
              type="number"
              min={0}
              max={600}
              className="aether-input font-mono"
              value={keepaliveDraft}
              onChange={(e) => setKeepaliveDraft(e.target.value)}
            />
          </div>
        </div>

        <div>
          <label
            className="block text-[12px] font-medium mb-1.5"
            style={{ color: "var(--text-secondary)" }}
          >
            {t.hosts.form.authType}
          </label>
          {(() => {
            const allowLocalSsh = isDesktopRuntime() || editing?.authType === "localSsh";
            const authOptions = [
              { id: "password" as const, label: t.hosts.form.authPassword, icon: Lock },
              { id: "key" as const, label: t.hosts.form.authKey, icon: KeyRound },
              ...(allowLocalSsh
                ? [
                    {
                      id: "localSsh" as const,
                      label: isZh ? "本机 SSH" : "Local ~/.ssh",
                      icon: Laptop,
                    },
                  ]
                : []),
            ];
            return (
              <div className={`grid gap-2 ${authOptions.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
                {authOptions.map((opt) => {
                  const Icon = opt.icon;
                  const selected = authType === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setAuthType(opt.id)}
                      className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-[12.5px] font-medium cursor-pointer transition-all"
                      style={{
                        background: selected ? "var(--accent-soft)" : "var(--bg-input)",
                        border: `1px solid ${
                          selected ? "var(--accent-border)" : "var(--border-subtle)"
                        }`,
                        color: selected ? "var(--text-primary)" : "var(--text-secondary)",
                      }}
                    >
                      <Icon size={13.5} style={{ color: selected ? "var(--accent)" : undefined }} />
                      <span className="truncate">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            );
          })()}
        </div>

        {authType === "password" && (
          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                className="block text-[12px] font-medium"
                style={{ color: "var(--text-secondary)" }}
              >
                {t.hosts.form.password}
              </label>
              {editing?.hasPassword && !clearPassword && !password && (
                <button
                  type="button"
                  onClick={() => setClearPassword(true)}
                  className="inline-flex items-center gap-1 text-[11px] hover:underline cursor-pointer"
                  style={{ color: "var(--status-danger)" }}
                >
                  <Trash2 size={11} />
                  <span>{isZh ? "清除已保存密码" : "Clear saved password"}</span>
                </button>
              )}
              {clearPassword && (
                <button
                  type="button"
                  onClick={() => setClearPassword(false)}
                  className="text-[11px] hover:underline cursor-pointer"
                  style={{ color: "var(--accent)" }}
                >
                  {isZh ? "已标记清除（点击撤销）" : "Will clear on save (Undo)"}
                </button>
              )}
            </div>
            <input
              type="password"
              className="aether-input"
              placeholder={
                editing?.hasPassword && !clearPassword
                  ? t.hosts.form.passwordKeepHint
                  : isZh
                    ? "可留空，连接途中再输入"
                    : "Optional — can be entered while connecting"
              }
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (e.target.value) setClearPassword(false);
              }}
            />
          </div>
        )}

        {authType === "key" && (
          <div>
            <label
              className="block text-[12px] font-medium mb-1.5"
              style={{ color: "var(--text-secondary)" }}
            >
              {t.hosts.form.selectKey}
            </label>
            <InlineKeyPicker
              value={keyId}
              onChange={setKeyId}
              allowEmpty
              emptyLabel={`-- ${t.common.none} --`}
            />
          </div>
        )}

        {authType === "localSsh" && (
          <div>
            <label
              className="block text-[12px] font-medium mb-1.5"
              style={{ color: "var(--text-secondary)" }}
            >
              {isZh ? "关联本机 ~/.ssh 密钥" : "Local ~/.ssh Identity"}
            </label>
            <LocalSshIdentityPicker
              value={identityFile}
              onChange={setIdentityFile}
            />
          </div>
        )}

        {/* Proxy / Jump Host (Bastion, SOCKS5, HTTP CONNECT) */}
        <div
          className="pt-2.5 space-y-2.5"
          style={{ borderTop: "1px solid var(--border-subtle)" }}
        >
          <div className="flex items-center justify-between gap-2">
            <label
              className="inline-flex items-center gap-1.5 text-[12px] font-medium"
              style={{ color: "var(--text-secondary)" }}
            >
              <Network size={13} style={{ color: "var(--accent)" }} />
              <span>{isZh ? "跳板机 / 代理通道" : "Jump Host / Proxy"}</span>
            </label>
            <div className="w-[180px]">
              <GlassSelect<ProxyType>
                size="sm"
                value={proxyType}
                onChange={(v) => {
                  setProxyType(v);
                  if (v === "http" && proxyPortDraft.trim() === "1080") {
                    setProxyPortDraft("8080");
                  }
                  if (v === "socks5" && proxyPortDraft.trim() === "8080") {
                    setProxyPortDraft("1080");
                  }
                }}
                options={[
                  { value: "none", label: isZh ? "直连（无代理）" : "Direct (None)" },
                  { value: "jumpHost", label: isZh ? "SSH 跳板机" : "SSH Jump Host" },
                  { value: "socks5", label: "SOCKS5" },
                  { value: "http", label: "HTTP CONNECT" },
                ]}
              />
            </div>
          </div>

          {proxyType === "jumpHost" && (
            <GlassSelect
              size="sm"
              value={jumpHostId}
              onChange={setJumpHostId}
              placeholder={isZh ? "选择已保存的跳板机..." : "Select jump host..."}
              options={hosts
                .filter((h) => h.id !== editing?.id)
                .map((h) => ({
                  value: h.id,
                  label: h.name,
                  description: formatHostDisplayAddress({
                    username: h.username || "root",
                    hostname: h.hostname,
                    port: h.port,
                    showIp: isHostIpRevealed(
                      h.id,
                      hostIpsVisible,
                      hostIpOverrides,
                    ),
                  }),
                }))}
            />
          )}

          {(proxyType === "socks5" || proxyType === "http") && (
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_92px] gap-2">
              <input
                className="aether-input font-mono text-[12.5px]"
                placeholder={isZh ? "代理地址（如 127.0.0.1）" : "Proxy host (e.g. 127.0.0.1)"}
                value={proxyHost}
                onChange={(e) => setProxyHost(e.target.value)}
              />
              <input
                type="number"
                min={1}
                max={65535}
                className="aether-input font-mono text-[12.5px]"
                value={proxyPortDraft}
                onChange={(e) => setProxyPortDraft(e.target.value)}
              />
              <input
                className="aether-input text-[12.5px]"
                placeholder={isZh ? "代理用户名（可选）" : "Proxy user (optional)"}
                value={proxyUsername}
                onChange={(e) => setProxyUsername(e.target.value)}
              />
              <input
                type="password"
                className="aether-input text-[12.5px]"
                placeholder={
                  editing?.proxy?.hasPassword && !clearProxyPassword
                    ? t.hosts.form.passwordKeepHint
                    : isZh
                      ? "代理密码（可选）"
                      : "Proxy pass"
                }
                value={proxyPassword}
                onChange={(e) => {
                  setProxyPassword(e.target.value);
                  if (e.target.value) setClearProxyPassword(false);
                }}
              />
              {editing?.proxy?.hasPassword && !proxyPassword && (
                <div className="sm:col-span-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setClearProxyPassword((v) => !v)}
                    className="text-[11px] cursor-pointer underline"
                    style={{
                      color: clearProxyPassword
                        ? "var(--status-danger)"
                        : "var(--text-muted)",
                    }}
                  >
                    {clearProxyPassword
                      ? isZh
                        ? "保存时将清除已存代理密码（点击取消）"
                        : "Saved proxy password will be cleared (undo)"
                      : isZh
                        ? "清除已保存的代理密码"
                        : "Clear saved proxy password"}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <div className="flex items-center justify-between mb-1 min-h-[18px]">
              <label
                className="block text-[12px] font-medium"
                style={{ color: "var(--text-secondary)" }}
              >
                {t.hosts.form.tags}
              </label>
              {(liveBadges.provider !== "generic" || liveBadges.os) && (
                <div className="flex items-center gap-1.5">
                  {liveBadges.provider !== "generic" && (
                    <span
                      title={
                        isZh
                          ? liveBadges.providerMeta.labelZh
                          : liveBadges.providerMeta.labelEn
                      }
                      className="inline-flex items-center"
                    >
                      <ProviderLogo provider={liveBadges.provider} size={15} />
                    </span>
                  )}
                  {liveBadges.os && (
                    <span
                      title={liveBadges.osMeta?.label}
                      className="inline-flex items-center"
                    >
                      <OsLogo os={liveBadges.os} size={14} />
                    </span>
                  )}
                </div>
              )}
            </div>
            <input
              className="aether-input"
              placeholder={
                isZh
                  ? "如 ubuntu, debian, prod（自动识别系统图标）"
                  : "e.g. ubuntu, debian, prod (auto OS icon)"
              }
              value={tags}
              onChange={(e) => setTags(e.target.value)}
            />
          </div>

          <div>
            <label
              className="block text-[12px] font-medium mb-1.5"
              style={{ color: "var(--text-secondary)" }}
            >
              {t.hosts.form.color}
            </label>
            <div className="flex items-center gap-2 pt-1 flex-wrap">
              {HOST_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className="w-6 h-6 rounded-full cursor-pointer transition-transform"
                  style={{
                    background: c,
                    transform: color === c ? "scale(1.15)" : "scale(1)",
                    boxShadow:
                      color === c
                        ? `0 0 0 2px var(--bg-elevated), 0 0 0 4px ${c}`
                        : "none",
                  }}
                />
              ))}
            </div>
          </div>
        </div>

        <div>
          <label
            className="block text-[12px] font-medium mb-1"
            style={{ color: "var(--text-secondary)" }}
          >
            {t.hosts.form.notes}
          </label>
          <textarea
            rows={2}
            className="aether-input resize-none"
            placeholder={t.hosts.form.notesPlaceholder}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn-ghost">
            {t.common.cancel}
          </button>
          <button type="submit" className="btn-primary" disabled={saving}>
            {t.common.save}
          </button>
        </div>
      </form>
    </Modal>
  );
};
