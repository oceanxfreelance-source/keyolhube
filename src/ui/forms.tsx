"use client";
// Form helpers: server actions return { ok, message, fields } and these components show the result.
import { createContext, startTransition, useActionState, useContext, useEffect, useRef, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { cx } from "./core";

export type ActionResult = { ok: boolean; message?: string; fields?: Record<string, string>; data?: Record<string, string> } | null;
type Action = (prev: ActionResult, fd: FormData) => Promise<ActionResult>;

const Pending = createContext(false);

export function SubmitButton({ children, className = "btn btn-primary", pendingText = "Saving…", disabled }: { children: ReactNode; className?: string; pendingText?: string; disabled?: boolean }) {
  const status = useFormStatus();
  const ctxPending = useContext(Pending);
  const pending = status.pending || ctxPending;
  return <button type="submit" className={className} disabled={pending || disabled} aria-busy={pending}>{pending ? pendingText : children}</button>;
}

/** A form bound to a server action, with an inline success or error message and per-field errors. */
export function ActionForm({ action, children, className, resetOnSuccess, render }: {
  action: Action; children?: ReactNode; className?: string; resetOnSuccess?: boolean;
  render?: (state: ActionResult) => ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok && resetOnSuccess) ref.current?.reset(); }, [state, resetOnSuccess]);
  // Submit through onSubmit (not the form action prop) so React does not clear what the user typed
  // when the server reports a validation error.
  return (
    <Pending.Provider value={pending}>
      <form ref={ref} className={className} noValidate onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
        startTransition(() => formAction(fd));
      }}>
        {render ? render(state) : children}
        <FormMessage state={state} />
      </form>
    </Pending.Provider>
  );
}

export function FormMessage({ state }: { state: ActionResult }) {
  if (!state?.message) return null;
  return (
    <p role={state.ok ? "status" : "alert"} className={cx("text-[13px] mt-3", state.ok ? "text-success" : "text-danger")}>{state.message}</p>
  );
}

export function fieldError(state: ActionResult, name: string) { return state?.fields?.[name]; }
