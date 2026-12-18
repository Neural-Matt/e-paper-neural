"use client";

import { ReactNode, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** Small popover menu: a trigger plus a panel that closes on outside click or Escape. */
export function Menu({
  trigger,
  children,
  align = "right",
  className,
  width = "w-64",
}: {
  trigger: (props: { open: boolean; toggle: () => void }) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: "left" | "right";
  className?: string;
  width?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className={cn("relative", className)}>
      {trigger({ open, toggle: () => setOpen((v) => !v) })}
      {open ? (
        <div
          role="menu"
          className={cn(
            "rise absolute z-50 mt-1.5 overflow-hidden rounded-xl border border-[var(--line)] bg-white py-1 shadow-xl",
            width,
            align === "right" ? "right-0" : "left-0",
          )}
        >
          {children(() => setOpen(false))}
        </div>
      ) : null}
    </div>
  );
}

export function MenuItem({
  icon,
  children,
  hint,
  onClick,
  href,
  disabled,
}: {
  icon?: ReactNode;
  children: ReactNode;
  hint?: ReactNode;
  onClick?: () => void;
  href?: string;
  disabled?: boolean;
}) {
  const body = (
    <>
      {icon ? <span className="mt-0.5 shrink-0 text-[var(--ink-3)]">{icon}</span> : null}
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-[var(--ink-1)]">{children}</span>
        {hint ? <span className="block text-xs text-[var(--ink-3)]">{hint}</span> : null}
      </span>
    </>
  );
  const cls = "flex w-full items-start gap-2.5 px-3 py-2 text-left hover:bg-[var(--surface-2)] disabled:opacity-50 disabled:hover:bg-transparent";
  if (href)
    return (
      <a role="menuitem" href={href} target="_blank" rel="noreferrer" className={cls} onClick={onClick}>
        {body}
      </a>
    );
  return (
    <button role="menuitem" type="button" className={cls} onClick={onClick} disabled={disabled}>
      {body}
    </button>
  );
}

export function MenuDivider() {
  return <div className="my-1 border-t border-[var(--line)]" />;
}
