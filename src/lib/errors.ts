// Errors with messages that are safe to show to users. Anything else is logged and shown generically.
export class AppError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) { super(message); }
}
export class ForbiddenError extends AppError { constructor(m = "You do not have permission to do this.") { super(m, 403, "forbidden"); } }
export class NotFoundError extends AppError { constructor(m = "Not found.") { super(m, 404, "not_found"); } }
export class ValidationError extends AppError {
  constructor(m: string, readonly fields: Record<string, string> = {}) { super(m, 400, "validation"); }
}
export class ConflictError extends AppError { constructor(m: string) { super(m, 409, "conflict"); } }
export class UnauthenticatedError extends AppError { constructor() { super("Please sign in.", 401, "unauthenticated"); } }

/** Turn any thrown value into a message that is safe to show. Unknown errors are logged, not exposed. */
export function safeMessage(e: unknown): string {
  if (e instanceof AppError) return e.message;
  const pgCode = (e as { code?: string; cause?: { code?: string } })?.code ?? (e as { cause?: { code?: string } })?.cause?.code;
  if (pgCode === "23505") return "That already exists. Please use a different value.";
  if (pgCode === "42501") return "You do not have permission to do this.";
  console.error("[procure] unexpected error", e);
  return "Something went wrong. Please try again.";
}
