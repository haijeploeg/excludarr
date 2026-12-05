import { useEffect, useRef, type ReactNode } from "react";
import { CircleCheck, CircleDashed, CircleX, X, type LucideIcon } from "lucide-react";
import type { Tone } from "./lib";

export function Toolbar({ children, end }: { children?: ReactNode; end?: ReactNode }) {
  return (
    <div className="toolbar" role="toolbar">
      <div className="toolbar-group">{children}</div>
      {end && <div className="toolbar-group">{end}</div>}
    </div>
  );
}

export function ToolButton({
  icon: Icon,
  label,
  onClick,
  disabled,
  spin,
  pressed,
  type = "button",
  form,
}: {
  icon: LucideIcon;
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  spin?: boolean;
  pressed?: boolean;
  type?: "button" | "submit";
  form?: string;
}) {
  return (
    <button
      type={type}
      form={form}
      className="tool"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed}
    >
      <Icon size={21} aria-hidden className={spin ? "spin" : undefined} />
      <span>{label}</span>
    </button>
  );
}

export function Pill({ tone = "grey", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`pill ${tone}`}>{children}</span>;
}

/** Three-valued evidence: matched, not matched, or unknown (never acted on). */
export function Mark({ result }: { result: boolean | null | undefined }) {
  if (result === true)
    return <CircleCheck className="mark yes" size={18} aria-label="Matched" role="img" />;
  if (result === false)
    return <CircleX className="mark no" size={18} aria-label="Not matched" role="img" />;
  return <CircleDashed className="mark unknown" size={18} aria-label="Unknown" role="img" />;
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal?.();
    if (!open && d.open) d.close?.();
  }, [open]);
  if (!open) return null;
  return (
    <dialog
      ref={ref}
      className={wide ? "modal wide" : "modal"}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <header className="modal-head">
        <h2>{title}</h2>
        <button type="button" className="icon-only" aria-label="Close" onClick={onClose}>
          <X size={20} aria-hidden />
        </button>
      </header>
      <div className="modal-body">{children}</div>
      {footer && <footer className="modal-foot">{footer}</footer>}
    </dialog>
  );
}

export function Field({
  label,
  help,
  children,
  htmlFor,
}: {
  label: string;
  help?: ReactNode;
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <div className="field">
      <label className="field-label" htmlFor={htmlFor}>
        {label}
      </label>
      <div className="field-control">
        {children}
        {help && <p className="help">{help}</p>}
      </div>
    </div>
  );
}

export function Segmented({
  value,
  options,
  onChange,
  label,
}: {
  value: string;
  options: [string, ReactNode][];
  onChange: (v: string) => void;
  label: string;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button
          type="button"
          role="radio"
          aria-checked={value === v}
          key={v}
          onClick={() => onChange(v)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function Empty({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <Icon size={40} aria-hidden />
      <h2>{title}</h2>
      {children}
    </div>
  );
}

export function Section({
  title,
  children,
  aside,
}: {
  title: string;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <section className="section">
      <div className="section-head">
        <h2>{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}
