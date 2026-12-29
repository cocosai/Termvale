import React, { useEffect, useState } from "react";
import { KeyRound, Laptop, Lock, Zap } from "lucide-react";
import { getDictionary } from "../../i18n";
import { isDesktopRuntime } from "../../services/bridge";
import { useAppStore } from "../../store/useAppStore";
import { useHostStore } from "../../store/useHostStore";
import { useKeyStore } from "../../store/useKeyStore";
import type { AuthType } from "../../types/api";
import {
  looksLikeSshCommand,
  parseSshCommand,
  type ParsedSshCommand,
} from "../../utils/sshCommandParser";
import { GlassCheckbox } from "../common/GlassControls";
import { Modal } from "../common/Modal";
import { InlineKeyPicker, LocalSshIdentityPicker } from "../keys/InlineKeyPicker";
import { startGuidedConnect } from "./ConnectFlowModal";
import { SshCommandFillBar } from "./SshCommandFillBar";

export const QuickConnectModal: React.FC = () => {
  const open = useAppStore((s) => s.quickConnectOpen);
  const setOpen = useAppStore((s) => s.setQuickConnectOpen);
  const locale = useAppStore((s) => s.settings.locale);
  const defaultPort = useAppStore((s) => s.settings.defaultPort);
  const defaultKeepaliveSecs = useAppStore((s) => s.settings.defaultKeepaliveSecs);
  const accentColor = useAppStore((s) => s.settings.appearance.accentColor);
  const pushToast = useAppStore((s) => s.pushToast);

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
  const [keyId, setKeyId] = useState("");
  const [identityFile, setIdentityFile] = useState("");
  const [notes, setNotes] = useState("");
  const [saveToHosts, setSaveToHosts] = useState(false);
  const [connecting, setConnecting] = useState(false);

  // Reset form cleanly on modal open without reacting to inline key list mutations
  useEffect(() => {
    if (!open) return;
    const currentKeys = useKeyStore.getState().keys;
    setName("");
    setHostname("");
    setPortDraft(String(defaultPort));
    setUsername("root");
    setAuthType("password");
    setPassword("");
    setNotes("");
    setIdentityFile("");
    setKeyId(currentKeys[0]?.id ?? "");
    setSaveToHosts(false);
  }, [open, defaultPort]);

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
    const hostClean = hostname.trim();
    const userClean = username.trim();
    const parsedPort = Number.parseInt(portDraft.trim(), 10);
    const portNum =
      Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535
        ? parsedPort
        : defaultPort;
    if (!hostClean) return;

    const displayLabel = name.trim() || `${userClean || "ssh"}@${hostClean}`;
    const chosenKeyId = authType === "key" ? keyId || null : null;

    setConnecting(true);
    try {
      let savedHost = null;
      if (saveToHosts) {
        savedHost = await upsertHost({
          id: null,
          name: displayLabel,
          hostname: hostClean,
          port: portNum,
          username: userClean,
          authType,
          password: authType === "password" && password ? password : null,
          keyId: chosenKeyId,
          identityFile: authType === "localSsh" ? identityFile || null : null,
          group: "General",
          tags: [],
          color: accentColor || "#6c72ff",
          keepaliveSecs: defaultKeepaliveSecs,
          notes: notes.trim(),
        });
      }

      // Hand off to the guided connection flow so missing credentials or auth rejections
      // guide the user step-by-step instead of failing with a dead error!
      setOpen(false);
      const pw = password;
      setPassword("");
      startGuidedConnect({
        host: savedHost,
        initial: {
          name: displayLabel,
          hostname: hostClean,
          port: portNum,
          username: userClean,
          authType,
          // When saved to vault, omit plaintext password so session uses stored vault creds & allows auto-reconnect!
          password: savedHost ? "" : pw,
          keyId: chosenKeyId,
          identityFile: authType === "localSsh" ? identityFile || null : null,
          keepaliveSecs: defaultKeepaliveSecs,
          notes: notes.trim(),
        },
        purpose: "terminal",
      });
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setConnecting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      title={t.titlebar.quickConnect}
      maxWidth={540}
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        {/* Optional Smart SSH Command Paste Bar */}
        <SshCommandFillBar onApply={applyParsed} />

        {/* Structured Form Fields */}
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_96px] gap-3">
          <div>
            <label
              className="block text-[12px] font-medium mb-1"
              style={{ color: "var(--text-secondary)" }}
            >
              {t.hosts.form.hostname}
            </label>
            <input
              autoFocus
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
              {t.hosts.form.name}
            </label>
            <input
              className="aether-input"
              placeholder={t.hosts.form.nameOptionalPlaceholder}
              value={name}
              onChange={(e) => setName(e.target.value)}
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
            const authOptions = [
              { id: "password" as const, label: t.hosts.form.authPassword, icon: Lock },
              { id: "key" as const, label: t.hosts.form.authKey, icon: KeyRound },
              ...(isDesktopRuntime()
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
            <label
              className="block text-[12px] font-medium mb-1"
              style={{ color: "var(--text-secondary)" }}
            >
              {t.hosts.form.password}
            </label>
            <input
              type="password"
              className="aether-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={
                isZh
                  ? "可留空，点击连接后按步骤输入"
                  : "Optional — prompted step-by-step on connect"
              }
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
            <InlineKeyPicker value={keyId} onChange={setKeyId} />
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

        <div>
          <label
            className="block text-[12px] font-medium mb-1"
            style={{ color: "var(--text-secondary)" }}
          >
            {t.hosts.form.notes}
          </label>
          <input
            className="aether-input"
            placeholder={t.hosts.form.notesPlaceholder}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <GlassCheckbox
            checked={saveToHosts}
            onChange={setSaveToHosts}
            label={t.hosts.saveToHosts}
          />

          <div className="flex items-center gap-2 ml-auto">
            <button type="button" onClick={() => setOpen(false)} className="btn-ghost">
              {t.common.cancel}
            </button>
            <button
              type="submit"
              className="btn-primary"
              disabled={connecting || !hostname.trim()}
            >
              <Zap size={14} />
              {connecting ? t.common.connecting : t.hosts.quickConnectAction}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
};
