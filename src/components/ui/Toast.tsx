"use client";

import { createContext, ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";

interface ToastAction {
  label: string;
  onClick: () => void;
}

interface ToastItem {
  id: number;
  message: string;
  tone: "success" | "error";
  action?: ToastAction;
}

interface ToastApi {
  pushToast: (message: string, options?: { action?: ToastAction; tone?: "success" | "error" }) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => setToasts((prev) => prev.filter((toast) => toast.id !== id)), []);

  const pushToast = useCallback<ToastApi["pushToast"]>(
    (message, options) => {
      const item: ToastItem = { id: Date.now() + Math.random(), message, tone: options?.tone ?? "success", action: options?.action };
      setToasts((prev) => [...prev.slice(-3), item]);
      setTimeout(() => dismiss(item.id), options?.action ? 6000 : 3200);
    },
    [dismiss],
  );

  const value = useMemo(() => ({ pushToast }), [pushToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[80] flex flex-col items-end gap-2" aria-live="polite">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className="rise pointer-events-auto flex items-center gap-3 rounded-xl bg-[var(--ink-1)] py-2.5 pl-3.5 pr-2.5 text-sm text-white shadow-xl"
          >
            {toast.tone === "error" ? <AlertTriangle className="h-4 w-4 text-amber-300" /> : <CheckCircle2 className="h-4 w-4 text-emerald-400" />}
            <span className="max-w-xs">{toast.message}</span>
            {toast.action ? (
              <button
                className="rounded-md px-2 py-1 text-xs font-semibold text-indigo-300 hover:bg-white/10"
                onClick={() => {
                  toast.action?.onClick();
                  dismiss(toast.id);
                }}
              >
                {toast.action.label}
              </button>
            ) : null}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used inside ToastProvider");
  }
  return context;
}
