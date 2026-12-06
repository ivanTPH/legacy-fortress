/**
 * Offer consent (owner, 5 Dec 2026). Two separate choices, both off by default:
 * - "Send me offers": marketing_preferences.marketing_opt_in
 * - "Use my Vault details to personalise offers": latest privacy_consents row for this purpose is "given"
 * An audience that uses anything in the Vault (Wills, executors, record types, value bands) only reaches people
 * who gave both. Account facts (plan, sign-up date, partner, set-up finished) need "Send me offers" only.
 */
export const PERSONALISE_PURPOSE = "personalised_offers";
export const PERSONALISE_NOTICE_VERSION = "2026-12-05";

type Client = { from: (table: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Saves both offer choices the same way from sign-up and from Settings. Records the personalise choice only when it changes. */
export async function saveOfferChoices(client: Client, userId: string, choices: { offers: boolean; personalise: boolean; previousPersonalise: boolean | null; source: "onboarding" | "settings" }) {
  const now = new Date().toISOString();
  const preference = await client.from("marketing_preferences").upsert({ user_id: userId, marketing_opt_in: choices.offers, updated_at: now }, { onConflict: "user_id" });
  if (preference.error) return { ok: false as const };
  const personalise = choices.offers && choices.personalise;
  if (choices.previousPersonalise === null ? personalise : personalise !== choices.previousPersonalise) {
    const consent = await client.from("privacy_consents").insert({
      user_id: userId, purpose: PERSONALISE_PURPOSE, channel: "email", status: personalise ? "given" : "withdrawn",
      notice_version: PERSONALISE_NOTICE_VERSION, notice_reference: choices.source === "onboarding" ? "onboarding" : "account/marketing-preference",
      source: choices.source, withdrawn_at: personalise ? null : now,
    });
    if (consent.error) return { ok: false as const };
  }
  return { ok: true as const, personalise };
}
