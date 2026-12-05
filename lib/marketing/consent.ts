/**
 * Offer consent (owner, 5 Dec 2026). Two separate choices, both off by default:
 * - "Send me offers": marketing_preferences.marketing_opt_in
 * - "Use my Vault details to personalise offers": latest privacy_consents row for this purpose is "given"
 * An audience that uses anything in the Vault (Wills, executors, record types, value bands) only reaches people
 * who gave both. Account facts (plan, sign-up date, partner, set-up finished) need "Send me offers" only.
 */
export const PERSONALISE_PURPOSE = "personalised_offers";
export const PERSONALISE_NOTICE_VERSION = "2026-12-05";
