/**
 * Card optional at sign-up (owner, 20 Dec 2026): a direct customer who skips the card can add up to 10 records free,
 * is reminded at each sign-in, and is paused for new records at 10 until a card starts the 14-day trial.
 * Dependency-free so it can be tested on its own.
 */
export type AllowanceView = { kind: "none" } | { kind: "using"; used: number; allowance: number; left: number } | { kind: "paused"; allowance: number };

export function allowanceView(status: { plan: string; freeAllowance?: number | null; freeUsed?: number | null; source?: string } | null): AllowanceView {
  if (!status || status.plan !== "free" || status.source === "partner") return { kind: "none" };
  const allowance = Number(status.freeAllowance ?? 0);
  if (allowance <= 0) return { kind: "none" };
  const used = Math.max(0, Number(status.freeUsed ?? 0));
  return used >= allowance ? { kind: "paused", allowance } : { kind: "using", used, allowance, left: allowance - used };
}

export function allowanceMessage(view: AllowanceView) {
  if (view.kind === "paused") return {
    title: "Your free records are used up",
    body: `You've added all ${view.allowance} free records. Everything is safe. Add a card to start your 14-day free trial and keep adding.`,
  };
  if (view.kind === "using") return {
    title: `${view.left} of ${view.allowance} free records left`,
    body: "Add a card any time to start your 14-day free trial, then £4.95 a month or £49.50 a year. Cancel any time.",
  };
  return null;
}
