import { TEST_PACK_DOMAIN, testMailRedirectTarget } from "./resendFetch.ts";

/**
 * Real addresses only: synthetic test domains (example.*, *.test, *.invalid, localhost) are never emailed.
 * One exception, TEST only: test-pack addresses (@testpack.example.test) count as deliverable while the TEST mail
 * redirect is switched on, because every email to them is then sent to the redirect inbox instead (resendFetch.ts).
 */
export function isDeliverableAddress(email: string | null | undefined) {
  const address = String(email ?? "").trim().toLowerCase();
  if (!address.includes("@")) return false;
  const domain = address.slice(address.lastIndexOf("@") + 1);
  if (domain === TEST_PACK_DOMAIN && testMailRedirectTarget()) return true;
  return !/(^|\.)(test|example|invalid|localhost)$/.test(domain) && !/^example\.(com|org|net)$/.test(domain);
}
