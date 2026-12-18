import { NextResponse } from "next/server";
import { requireAdminAccess, requireAdminCapability } from "@/lib/admin/access";
import { lapsedVaultCounts } from "@/lib/billing/accessLifecycle";

const NO_STORE = { "Cache-Control": "private, no-store" };
const fail = (message: string, status = 400) => NextResponse.json({ ok: false, message }, { status, headers: NO_STORE });

async function gate(request: Request, write: boolean) {
  const admin = await requireAdminAccess(request);
  if (!admin.ok) return { error: fail(admin.message, admin.status) } as const;
  const denied = requireAdminCapability(admin.access, write ? "admin_users:manage" : "users:lookup");
  if (denied) return { error: fail(denied.message, denied.status) } as const;
  return { admin } as const;
}

/** GET — counts only: paid vaults where payment stopped, by stage. */
export async function GET(request: Request) {
  const gated = await gate(request, false);
  if ("error" in gated) return gated.error;
  const lapsed = await lapsedVaultCounts(gated.admin.adminClient).catch(() => null);
  return NextResponse.json({ ok: true, lapsed }, { headers: NO_STORE });
}

/** POST — retired (owner, 18 Dec 2026): the free plan continues, so there is no "free plan ends" notice to send. */
export async function POST(request: Request) {
  const gated = await gate(request, true);
  if ("error" in gated) return gated.error;
  return fail("The free plan continues (10 records and invitations), so there is no notice to send.", 410);
}
