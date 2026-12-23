import type { BatchProgress } from "~~/utils/tokenization/marketplace-batch";

export function BatchStatus({ progress, error }: { progress?: BatchProgress; error: string }) {
  return (
    <div className="space-y-2 w-full">
      {progress && (
        <div role="status" aria-live="polite" className="text-sm">
          已完成 {progress.done}/{progress.total} 项
          {progress.current !== undefined ? ` · 当前 #${progress.current}` : ""}
          <progress className="progress progress-primary w-full" value={progress.done} max={progress.total || 1} />
        </div>
      )}
      {error && (
        <div role="alert" className="alert alert-error text-sm break-words">
          {error}
        </div>
      )}
    </div>
  );
}
