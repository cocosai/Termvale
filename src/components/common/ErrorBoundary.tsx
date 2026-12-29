import React from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

interface ErrorBoundaryProps {
  name?: string;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Isolates unexpected UI render exceptions so a single view failure never white-screens
 * the entire application or kills live SSH terminals.
 */
export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error): void {
    console.error(`[Termvale ErrorBoundary:${this.props.name ?? "root"}]`, error);
  }

  render(): React.ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    const isZh =
      typeof document !== "undefined"
        ? document.documentElement.lang.toLowerCase().startsWith("zh")
        : true;

    return (
      <div className="h-full w-full flex items-center justify-center p-6">
        <div className="surface-card max-w-md w-full p-6 text-center space-y-3">
          <div
            className="w-11 h-11 rounded-2xl mx-auto flex items-center justify-center"
            style={{
              background: "var(--status-danger-soft)",
              color: "var(--status-danger)",
            }}
          >
            <AlertTriangle size={20} />
          </div>
          <h3 className="text-[15px] font-semibold">
            {isZh ? "该视图遇到渲染异常" : "This view encountered an unexpected error"}
          </h3>
          <p
            className="text-[12px] font-mono break-words px-3 py-2 rounded-xl"
            style={{
              background: "var(--bg-input)",
              color: "var(--text-secondary)",
            }}
          >
            {error.message || String(error)}
          </p>
          <div className="pt-1 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => this.setState({ error: null })}
              className="btn-primary text-[12.5px]"
            >
              <RotateCcw size={13.5} />
              <span>{isZh ? "重试恢复" : "Recover View"}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
