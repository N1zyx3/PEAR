"use client";

import {
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from "react";

import { cn } from "@/lib/cn";

/*
 * PEAR design system primitives.
 *
 * Everything shares one visual language: square corners, hairline olive
 * borders, phosphor as the single accent and uppercase mono micro-labels.
 * Components stay unstyled-by-default enough to keep ad-hoc layouts easy.
 */

type ButtonVariant = "primary" | "ghost" | "danger" | "subtle" | "bare";
type ButtonSize = "sm" | "md" | "icon";

const BUTTON_BASE =
  "inline-flex items-center justify-center gap-1.5 font-mono uppercase tracking-[0.18em] transition-colors focus-ring disabled:cursor-not-allowed disabled:opacity-50";

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "border border-phosphor/60 bg-phosphor/10 text-phosphor hover:bg-phosphor/20 active:bg-phosphor/25",
  ghost: "border border-olive-700 text-paper-dim hover:border-phosphor/60 hover:text-phosphor",
  danger: "border border-rust/60 text-rust hover:bg-rust/10",
  subtle:
    "border border-olive-700/60 bg-olive-950/50 text-paper hover:border-phosphor/40 hover:text-phosphor",
  bare: "text-paper-dim hover:text-phosphor",
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: "px-2.5 py-1 text-[10px]",
  md: "px-3 py-2 text-[11px]",
  icon: "size-9 text-sm",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export function Button({
  variant = "ghost",
  size = "md",
  className,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      className={cn(BUTTON_BASE, BUTTON_VARIANTS[variant], BUTTON_SIZES[size], className)}
      type={type}
      {...props}
    />
  );
}

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        "inline-flex min-w-5 items-center justify-center border border-olive-700 bg-olive-950/80 px-1 py-0.5 font-mono text-[9px] uppercase tracking-[0.08em] text-paper-dim",
        className,
      )}
    >
      {children}
    </kbd>
  );
}

export function Panel({
  title,
  description,
  action,
  children,
  className,
  headingLevel = 2,
  id,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  headingLevel?: 1 | 2 | 3;
  id?: string;
}) {
  const Heading = headingLevel === 1 ? "h1" : headingLevel === 3 ? "h3" : "h2";

  return (
    <section className={cn("crt-panel flex flex-col gap-4 p-4 sm:p-5", className)} id={id}>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-olive-700/70 pb-3">
        <div>
          <Heading className="font-display text-base tracking-wide text-paper">{title}</Heading>
          {description ? (
            <p className="mt-1 text-xs leading-relaxed text-paper-dim">{description}</p>
          ) : null}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

export function Field({
  label,
  hint,
  error,
  htmlFor,
  children,
  className,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  htmlFor: string;
  children: ReactNode;
  className?: string;
}) {
  const hintId = `${htmlFor}-hint`;
  const errorId = `${htmlFor}-error`;

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label
        className="font-mono text-[10px] uppercase tracking-[0.2em] text-paper-dim"
        htmlFor={htmlFor}
      >
        {label}
      </label>
      {children}
      {hint && !error ? (
        <p className="text-[11px] leading-relaxed text-paper-dim/80" id={hintId}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p className="text-[11px] text-rust" id={errorId} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export const inputClass =
  "w-full border border-olive-700 bg-olive-950/70 px-3 py-2 font-mono text-sm text-paper outline-none transition-colors placeholder:text-paper-dim/50 focus:border-phosphor/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-phosphor";

export function TextInput({ className, ...props }: ComponentPropsWithoutRef<"input">) {
  return <input className={cn(inputClass, className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentPropsWithoutRef<"textarea">) {
  return <textarea className={cn(inputClass, "min-h-20 resize-y", className)} {...props} />;
}

export function Select({ className, ...props }: ComponentPropsWithoutRef<"select">) {
  return <select className={cn(inputClass, "pr-8", className)} {...props} />;
}

type Tone = "ok" | "error" | "info" | "muted";

const TONE_CLASSES: Record<Tone, string> = {
  ok: "border-patina/50 bg-patina/10 text-paper",
  error: "border-rust/60 bg-rust/10 text-paper",
  info: "border-phosphor/40 bg-phosphor/10 text-paper",
  muted: "border-olive-700/60 bg-olive-950/40 text-paper-dim",
};

export function Alert({
  tone = "error",
  children,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <p
      className={cn("border px-3 py-2 text-xs", TONE_CLASSES[tone], className)}
      role={tone === "error" ? "alert" : "status"}
    >
      {children}
    </p>
  );
}

const BADGE_CLASSES: Record<Tone, string> = {
  ok: "border-patina/50 bg-patina/10 text-patina",
  error: "border-rust/50 bg-rust/15 text-rust",
  info: "border-phosphor/50 bg-phosphor/10 text-phosphor",
  muted: "border-olive-700/60 text-paper-dim",
};

export function Badge({
  tone = "muted",
  children,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 border px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em]",
        BADGE_CLASSES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
}) {
  const descriptionId = useId();

  return (
    <div className="flex items-start justify-between gap-3">
      <span className="min-w-0">
        <span className="block font-mono text-[10px] uppercase tracking-[0.16em] text-paper-dim">
          {label}
        </span>
        {description ? (
          <span
            className="mt-0.5 block text-[11px] leading-relaxed text-paper-dim/80"
            id={descriptionId}
          >
            {description}
          </span>
        ) : null}
      </span>
      <button
        aria-checked={checked}
        aria-describedby={description ? descriptionId : undefined}
        aria-label={typeof label === "string" ? label : undefined}
        className={cn(
          "relative mt-0.5 h-5 w-10 shrink-0 border transition-colors focus-ring",
          checked ? "border-phosphor/70 bg-phosphor/25" : "border-olive-700 bg-olive-950",
        )}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        role="switch"
        type="button"
      >
        <span
          aria-hidden="true"
          className={cn(
            "absolute top-0.5 size-3.5 transition-[left]",
            checked ? "left-[calc(100%-1rem)] bg-phosphor" : "left-0.5 bg-paper-dim",
          )}
        />
      </button>
    </div>
  );
}

export function Spinner({ label = "Загрузка" }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.2em] text-phosphor-dim">
      <span
        aria-hidden="true"
        className="size-3 animate-spin border border-phosphor/30 border-t-phosphor"
      />
      {label}
    </span>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
      <p className="font-display text-lg tracking-wide text-paper">{title}</p>
      {description ? (
        <p className="max-w-sm text-sm leading-relaxed text-paper-dim">{description}</p>
      ) : null}
      {action}
    </div>
  );
}

export function Progress({ value, label }: { value: number; label?: string }) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));

  return (
    <div
      aria-label={label}
      aria-valuemax={100}
      aria-valuemin={0}
      aria-valuenow={clamped}
      className="h-1 w-full bg-olive-800"
      role="progressbar"
    >
      <div
        className="h-full bg-phosphor transition-[width] duration-200"
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  className,
  closeLabel = "Закрыть",
  labelledBy: labelledByProp,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
  closeLabel?: string;
  labelledBy?: string;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const generatedId = useId();
  const titleId = labelledByProp ?? `dialog-title-${generatedId}`;
  const descriptionId = `dialog-description-${generatedId}`;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) {
      return;
    }

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const dialog = ref.current;
    if (!dialog) {
      return;
    }

    const onCancel = (event: Event) => {
      event.preventDefault();
      onClose();
    };

    dialog.addEventListener("cancel", onCancel);
    return () => dialog.removeEventListener("cancel", onCancel);
  }, [open, onClose]);

  return (
    <dialog
      aria-describedby={description ? descriptionId : undefined}
      aria-labelledby={titleId}
      className={cn("w-[min(92vw,42rem)] text-paper", className)}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      ref={ref}
    >
      <div className="flex flex-col">
        <header className="flex items-start justify-between gap-3 border-b border-olive-700/70 px-5 py-4">
          <div>
            <h2 className="font-display text-lg tracking-wide text-paper" id={titleId}>
              {title}
            </h2>
            {description ? (
              <p className="mt-1 text-xs leading-relaxed text-paper-dim" id={descriptionId}>
                {description}
              </p>
            ) : null}
          </div>
          <Button aria-label={closeLabel} onClick={onClose} size="icon" variant="bare">
            ✕
          </Button>
        </header>
        <div className="px-5 py-4">{children}</div>
        {footer ? (
          <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-olive-700/70 px-5 py-3">
            {footer}
          </footer>
        ) : null}
      </div>
    </dialog>
  );
}
