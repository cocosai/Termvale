import React, { useEffect, useMemo, useState } from "react";
import {
  Code2,
  Copy,
  ClipboardPaste,
  CopyPlus,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useAppStore } from "../../store/useAppStore";
import { useSnippetStore } from "../../store/useSnippetStore";
import {
  commandCatalog,
  filterCommands,
  type CommandItem,
} from "../../utils/commandCatalog";
import { requestConfirm } from "../common/ConfirmDialog";
import { GlassSelect, GlassSwitch } from "../common/GlassControls";

interface SnippetsDrawerProps {
  onRunSnippet: (command: string, autoEnter: boolean) => void;
  broadcastEnabled: boolean;
  connected: boolean;
  onClose?: () => void;
}

export const SnippetsDrawer: React.FC<SnippetsDrawerProps> = ({
  onRunSnippet,
  broadcastEnabled,
  connected,
  onClose,
}) => {
  const locale = useAppStore((s) => s.settings.locale);
  const pushToast = useAppStore((s) => s.pushToast);
  const snippets = useSnippetStore((s) => s.snippets);
  const loaded = useSnippetStore((s) => s.loaded);
  const loadError = useSnippetStore((s) => s.loadError);
  const loadSnippets = useSnippetStore((s) => s.loadSnippets);
  const upsertSnippet = useSnippetStore((s) => s.upsertSnippet);
  const deleteSnippet = useSnippetStore((s) => s.deleteSnippet);

  const isZh = locale === "zh-CN";

  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [builtIn, setBuiltIn] = useState(snippets.length === 0);
  const [editing, setEditing] = useState<CommandItem | null>(null);
  const [showForm, setShowForm] = useState(false);

  const [name, setName] = useState("");
  const [cmd, setCmd] = useState("");
  const [catInput, setCatInput] = useState("General");
  const [desc, setDesc] = useState("");
  const [autoEnter, setAutoEnter] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!loaded) {
      void loadSnippets();
    }
  }, [loaded, loadSnippets]);

  const catalog = useMemo(() => commandCatalog(locale), [locale]);
  const items = builtIn ? catalog : snippets;
  const categories = [...new Set(items.map((s) => s.category).filter(Boolean))];
  const activeCategory = categories.includes(category) ? category : "";
  const filtered = filterCommands(items, query, activeCategory);
  const switchList = (builtin: boolean) => {
    setBuiltIn(builtin);
    setQuery("");
    setCategory("");
  };

  const copyCommand = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      pushToast("success", isZh ? "命令已复制" : "Command copied");
    } catch (err) {
      pushToast("error", String(err));
    }
  };

  const openCreate = () => {
    setEditing(null);
    setName("");
    setCmd("");
    setCatInput("General");
    setDesc("");
    setAutoEnter(false);
    setShowForm(true);
  };

  const openEdit = (snippet: CommandItem) => {
    setEditing(builtIn ? null : snippet);
    setName(snippet.name);
    setCmd(snippet.command);
    setCatInput(snippet.category || "General");
    setDesc(snippet.description);
    setAutoEnter(snippet.autoEnter);
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !cmd.trim()) {
      pushToast(
        "warning",
        isZh ? "名称与命令内容不能为空" : "Name and command are required",
      );
      return;
    }
    setSaving(true);
    try {
      await upsertSnippet({
        id: editing?.id ?? null,
        name: name.trim(),
        command: cmd,
        category: catInput.trim() || "General",
        description: desc.trim(),
        autoEnter,
      });
      setShowForm(false);
      setEditing(null);
      switchList(false);
      pushToast("success", isZh ? "命令片段已保存" : "Snippet saved");
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (snippet: CommandItem) => {
    const ok = await requestConfirm({
      title: isZh ? "删除片段" : "Delete Snippet",
      message: isZh
        ? `确认删除命令片段「${snippet.name}」？`
        : `Delete command snippet "${snippet.name}"?`,
      confirmLabel: isZh ? "删除" : "Delete",
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteSnippet(snippet.id);
    } catch (err) {
      pushToast("error", String(err));
    }
  };

  return (
    <div className="h-full flex flex-col overflow-hidden p-3 gap-3">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Code2 size={15} style={{ color: "var(--accent)" }} />
          <h2 className="text-[13.5px] font-semibold truncate">
            {isZh ? "常用命令片段" : "Command Snippets"}
          </h2>
          <span
            className="text-[10.5px] font-mono px-1.5 py-0.25 rounded-full"
            style={{
              background: "var(--bg-surface-active)",
              color: "var(--text-secondary)",
            }}
          >
            {filtered.length}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={openCreate}
            disabled={showForm || !loaded}
            className="btn-subtle py-1 px-2 text-[11.5px]"
          >
            <Plus size={12.5} />
            <span>{isZh ? "新建" : "New"}</span>
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title={isZh ? "关闭" : "Close"}
              className="btn-ghost p-1.5 rounded-[8px]"
            >
              <X size={13.5} />
            </button>
          )}
        </div>
      </div>

      {/* Create / Edit Form */}
      {showForm && (
        <form onSubmit={handleSubmit} className="overflow-y-auto space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <input
              className="aether-input text-[12px]"
              placeholder={isZh ? "片段名称" : "Snippet name"}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <input
              className="aether-input text-[12px]"
              placeholder={isZh ? "分类 (如 Docker)" : "Category"}
              value={catInput}
              onChange={(e) => setCatInput(e.target.value)}
            />
          </div>

          <textarea
            rows={6}
            className="aether-input font-mono text-[12px]"
            placeholder={
              isZh ? "输入要发送的 Shell 命令..." : "Shell command to send..."
            }
            value={cmd}
            onChange={(e) => setCmd(e.target.value)}
          />

          <input
            className="aether-input text-[11.5px]"
            placeholder={isZh ? "简短说明（可选）" : "Short note (optional)"}
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
          />

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <label className="flex items-center gap-2 text-[11.5px] cursor-pointer">
              <GlassSwitch checked={autoEnter} onChange={setAutoEnter} />
              <span style={{ color: "var(--text-secondary)" }}>
                {isZh ? "发送后自动回车执行" : "Auto-press Enter"}
              </span>
            </label>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  setEditing(null);
                }}
                className="btn-ghost py-1 px-2 text-[11.5px]"
              >
                {isZh ? "取消" : "Cancel"}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="btn-primary py-1 px-2.5 text-[11.5px]"
              >
                {isZh ? "保存" : "Save"}
              </button>
            </div>
          </div>
        </form>
      )}

      {!showForm && (
        <>
          <div className="space-y-2 shrink-0">
            <div className="grid grid-cols-2 gap-1 bg-[var(--bg-input)] rounded-lg p-1">
              {[true, false].map((builtin) => (
                <button
                  type="button"
                  key={String(builtin)}
                  aria-pressed={builtIn === builtin}
                  className="py-1.5 text-xs font-medium rounded-md cursor-pointer hover:text-[var(--accent)]"
                  style={
                    builtIn === builtin
                      ? {
                          color: "var(--accent)",
                          background: "var(--accent-soft)",
                        }
                      : undefined
                  }
                  onClick={() => switchList(builtin)}
                >
                  {builtin
                    ? isZh
                      ? "内置命令"
                      : "Built-in"
                    : isZh
                      ? "我的片段"
                      : "My snippets"}
                  <span className="ml-1.5 text-[11px] font-mono">
                    {builtin ? catalog.length : snippets.length}
                  </span>
                </button>
              ))}
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_108px] gap-2 items-center">
              <div className="relative">
                <span
                  className="aether-input-icon left-2.5 text-[var(--text-muted)]"
                  aria-hidden="true"
                >
                  <Search size={13} />
                </span>
                <input
                  className="aether-input pl-8 py-1.5 text-[12px]"
                  type="search"
                  placeholder={isZh ? "搜索命令或名称" : "Search commands"}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>

              <GlassSelect
                size="sm"
                ariaLabel={isZh ? "命令分类" : "Category"}
                options={[
                  { value: "", label: isZh ? "全部分类" : "All groups" },
                  ...categories.map((cat) => ({ value: cat, label: cat })),
                ]}
                value={activeCategory}
                onChange={setCategory}
              />
            </div>
          </div>

          {/* Snippets List */}
          {!builtIn && loadError && (
            <div
              role="alert"
              className="text-xs break-words text-[var(--status-danger)]"
            >
              {loadError}
              <button
                type="button"
                className="btn-ghost ml-2 underline"
                onClick={() => void loadSnippets()}
              >
                {isZh ? "重试" : "Retry"}
              </button>
            </div>
          )}
          <div
            key={`${builtIn}:${activeCategory}:${query}`}
            className="flex-1 min-h-0 overflow-y-auto"
          >
            {filtered.length === 0 ? (
              <div
                className="surface-card p-6 text-center text-[12px] space-y-1.5"
                style={{ color: "var(--text-muted)" }}
              >
                <Code2 size={20} className="mx-auto opacity-40" />
                <div>
                  {items.length
                    ? isZh
                      ? "没有匹配的命令"
                      : "No matches"
                    : isZh
                      ? "暂无个人片段"
                      : "No saved snippets"}
                </div>
              </div>
            ) : (
              filtered.map((item) => (
                <div
                  key={item.id}
                  className="px-1 py-2.5 space-y-1.5 border-b border-[var(--border-subtle)]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="text-[12.5px] font-semibold truncate"
                          title={item.name}
                        >
                          {item.name}
                        </span>
                        <span
                          className="text-[10px] px-1.5 py-0.25 rounded shrink-0 truncate max-w-[42%]"
                          style={{
                            background: "var(--bg-surface-active)",
                            color: "var(--text-muted)",
                          }}
                        >
                          {item.category}
                        </span>
                      </div>
                      {item.description && (
                        <div
                          className="text-[11px] truncate mt-0.5"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {item.description}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        className="btn-ghost p-1 rounded"
                        title={isZh ? "复制命令" : "Copy command"}
                        onClick={() => void copyCommand(item.command)}
                      >
                        <Copy size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(item)}
                        disabled={!loaded}
                        className="btn-ghost p-1 rounded"
                        title={
                          builtIn
                            ? isZh
                              ? "另存为我的片段"
                              : "Save as my snippet"
                            : isZh
                              ? "编辑"
                              : "Edit"
                        }
                      >
                        {builtIn ? (
                          <CopyPlus size={13} />
                        ) : (
                          <Pencil size={13} />
                        )}
                      </button>
                      {!builtIn && (
                        <button
                          type="button"
                          onClick={() => void handleDelete(item)}
                          className="btn-ghost p-1 rounded hover:text-rose-400"
                          title={isZh ? "删除" : "Delete"}
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={!connected}
                        title={
                          isZh ? "仅填入，不自动回车" : "Insert without Enter"
                        }
                        className="btn-subtle py-1 px-2 text-[11px]"
                        style={{
                          color: broadcastEnabled
                            ? "var(--status-warning)"
                            : "var(--accent)",
                        }}
                        onClick={() => onRunSnippet(item.command, false)}
                      >
                        <ClipboardPaste size={12} />
                        {broadcastEnabled
                          ? isZh
                            ? "广播填入"
                            : "Broadcast"
                          : isZh
                            ? "填入"
                            : "Insert"}
                      </button>
                    </div>
                  </div>

                  <pre
                    className="m-0 px-2.5 py-1.5 rounded-lg font-mono text-[11px] overflow-x-auto whitespace-pre-wrap break-all"
                    style={{
                      background: "var(--bg-input)",
                      color: "var(--text-secondary)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    {item.command}
                  </pre>

                  {item.autoEnter && (
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="text-[10.5px]"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {isZh ? "自动回车" : "Auto Enter"}
                      </span>
                      <button
                        type="button"
                        disabled={!connected}
                        onClick={() =>
                          onRunSnippet(item.command, item.autoEnter)
                        }
                        className="btn-subtle py-1 px-2.5 text-[11.5px]"
                        style={
                          broadcastEnabled
                            ? {
                                borderColor: "var(--status-warning)",
                                color: "var(--status-warning)",
                              }
                            : undefined
                        }
                      >
                        <Play size={11} />
                        <span>
                          {broadcastEnabled
                            ? isZh
                              ? "广播执行"
                              : "Broadcast"
                            : isZh
                              ? "执行"
                              : "Run"}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
};
