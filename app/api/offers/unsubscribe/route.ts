import { createSupabaseAdminClient } from "@/lib/supabaseAdmin";
import { unsubscribeByToken } from "@/lib/marketing/campaigns";

/**
 * Unsubscribe from offer emails (owner, 5 Dec 2026). Works without signing in and says nothing about who.
 * Opening the link shows one button (so email scanners can't unsubscribe people by opening links); mail apps'
 * one-click unsubscribe POSTs straight here.
 */
const page = (body: string) => new Response(
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Legacy Fortress</title></head><body style="font-family:system-ui,sans-serif;max-width:480px;margin:48px auto;padding:0 20px;color:#1F1A17;line-height:1.5"><h1 style="font-size:22px">Legacy Fortress</h1>${body}<p><a href="/account/marketing-preference">Change your choices in Settings</a></p></body></html>`,
  { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
);
const tokenOf = (request: Request) => (new URL(request.url).searchParams.get("token") ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 100);

export async function GET(request: Request) {
  const token = tokenOf(request);
  return page(`<p>Stop sending me offer emails?</p><form method="post" action="/api/offers/unsubscribe?token=${token}"><button type="submit" style="min-height:44px;padding:0 18px;border-radius:12px;border:0;background:#8C4A32;color:#fff;font:inherit;font-weight:600">Unsubscribe</button></form>`);
}

export async function POST(request: Request) {
  const admin = createSupabaseAdminClient();
  const done = admin ? await unsubscribeByToken(admin, tokenOf(request)).catch(() => false) : false;
  return page(done ? "<p>You won't receive offer emails from us any more.</p>" : "<p>This unsubscribe link isn't valid any more. You can change your choices in Settings.</p>");
}
