import React, { useEffect, useRef, useState } from "react";
import { Check, Sparkles } from "lucide-react";
import { getDictionary } from "../../i18n";
import { useAppStore } from "../../store/useAppStore";
import {
  parseSshCommand,
  type ParsedSshCommand,
} from "../../utils/sshCommandParser";

interface SshCommandFillBarProps {
  onApply: (parsed: ParsedSshCommand) => void;
}

/**
 * Compact smart-fill input: users can paste a full SSH command copied from a cloud
 * console (e.g. `ssh -p 2222 -i ~/.ssh/id_ed25519 root@10.0.0.1`) to auto-populate
 * every structured field below.
 */
export const SshCommandFillBar: React.FC<SshCommandFillBarProps> = ({
  onApply,
}) => {
  const locale = useAppStore((s) => s.settings.locale);
  const pushToast = useAppStore((s) => s.pushToast);
  const t = getDictionary(locale);

  const [command, setCommand] = useState("");
  const [filledBadge, setFilledBadge] = useState(false);
  const badgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (badgeTimerRef.current) clearTimeout(badgeTimerRef.current);
    };
  }, []);

  const tryParse = (raw: string, silentIfInvalid = false) => {
    const parsed = parseSshCommand(raw);
    if (!parsed) {
      if (!silentIfInvalid && raw.trim()) {
        pushToast("warning", t.hosts.smartFill.invalid);
      }
      return false;
    }
    onApply(parsed);
    setFilledBadge(true);
    if (badgeTimerRef.current) clearTimeout(badgeTimerRef.current);
    badgeTimerRef.current = setTimeout(() => setFilledBadge(false), 2000);
    return true;
  };

  return (
    <div
      className="flex items-center gap-2 p-1.5 rounded-lg"
      style={{
        background: "var(--accent-soft)",
        border: "1px solid var(--accent-border)",
      }}
    >
      <Sparkles
        size={14}
        className="ml-1.5 shrink-0"
        style={{ color: "var(--accent)" }}
      />
      <input
        type="text"
        className="flex-1 min-w-0 bg-transparent outline-none text-[12px] font-mono placeholder:font-sans"
        style={{ color: "var(--text-primary)" }}
        placeholder={t.hosts.smartFill.placeholder}
        value={command}
        onChange={(e) => setCommand(e.target.value)}
        onPaste={(e) => {
          const text = e.clipboardData.getData("text");
          if (text && tryParse(text, true)) {
            e.preventDefault();
            setCommand(text.trim());
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            tryParse(command);
          }
        }}
      />
      {filledBadge ? (
        <span
          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium shrink-0"
          style={{
            background: "var(--status-success-soft)",
            color: "var(--status-success)",
          }}
        >
          <Check size={12} />
          {t.hosts.smartFill.filled}
        </span>
      ) : (
        <button
          type="button"
          onClick={() => tryParse(command)}
          disabled={!command.trim()}
          className="btn-subtle py-1 px-2.5 text-[11.5px] shrink-0"
        >
          {t.hosts.smartFill.parseBtn}
        </button>
      )}
    </div>
  );
};
