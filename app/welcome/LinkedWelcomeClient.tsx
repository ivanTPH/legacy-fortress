"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Icon from "../../components/ui/Icon";
import { supabase } from "../../lib/supabaseClient";
import { waitForActiveUser } from "../../lib/auth/session";
import { getLinkedFortressAccessLabel, loadLinkedFortressSummaries, setStoredLinkedGrantId, type LinkedFortressSummary } from "../../lib/access-control/viewerAccess";
import { loadProfileWorkspace, saveProfileWorkspace, type LoadedProfileWorkspace } from "../../lib/profile/workspace";
import { applyPartnerTheme, loadPartnerBrandOnce } from "../../components/partners/PartnerBrand";

// Linked welcome (owner, 21 Dec 2026): someone invited to help with another person's Vault gets two short screens
// once — confirm who they are, then what has been shared — instead of landing with no explanation. It changes no
// access: what they see is still only what the owner saved for them. Seen once per account (user metadata).
export const LINKED_WELCOME_SEEN = "linked_welcome_seen_at";

const firstWord = (name: string) => name.trim().split(/\s+/)[0] || name;

export default function LinkedWelcomeClient() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [screen, setScreen] = useState<"you" | "shared">("you");
  const [vaults, setVaults] = useState<LinkedFortressSummary[]>([]);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [mobile, setMobile] = useState("");
  const profileRef = useRef<LoadedProfileWorkspace | null>(null);
  const userIdRef = useRef("");
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    let mounted = true;
    void (async () => {
      const user = await waitForActiveUser(supabase, { attempts: 5, delayMs: 150 });
      if (!user) { router.replace("/sign-in"); return; }
      const [summaries, profile, brand] = await Promise.all([
        loadLinkedFortressSummaries(supabase, user.id).catch(() => [] as LinkedFortressSummary[]),
        loadProfileWorkspace(supabase, { userId: user.id, baseEmail: user.email ?? "" }).catch(() => null),
        loadPartnerBrandOnce(),
      ]);
      if (!mounted) return;
      if (!summaries.length) { router.replace("/dashboard"); return; }
      applyPartnerTheme(brand);
      userIdRef.current = user.id;
      profileRef.current = profile;
      setVaults(summaries);
      setFirstName(profile?.form.first_name || String(user.user_metadata?.first_name ?? ""));
      setLastName(profile?.form.last_name || String(user.user_metadata?.last_name ?? ""));
      setMobile(profile?.form.mobile_number ?? "");
      setLoading(false);
    })();
    return () => { mounted = false; };
  }, [router]);

  useEffect(() => { if (!loading) headingRef.current?.focus(); }, [screen, loading]);

  async function markSeen() {
    await supabase.auth.updateUser({ data: { [LINKED_WELCOME_SEEN]: new Date().toISOString() } }).catch(() => null);
  }

  async function saveYou() {
    setStatus("");
    if (!firstName.trim() || !lastName.trim()) { setStatus("Please add your first and last name."); return; }
    setSaving(true);
    try {
      const profile = profileRef.current;
      const next = { first_name: firstName.trim(), last_name: lastName.trim(), mobile_number: mobile.trim() };
      if (profile && (Object.keys(next) as Array<keyof typeof next>).some((key) => (profile.form[key] ?? "") !== next[key])) {
        await saveProfileWorkspace(supabase, { userId: userIdRef.current, form: { ...profile.form, ...next }, support: profile.support });
      }
      setScreen("shared");
    } catch (error) {
      setStatus(`Could not save that: ${error instanceof Error ? error.message : "Unknown error"}`);
    } finally {
      setSaving(false);
    }
  }

  async function open(vault: LinkedFortressSummary) {
    setSaving(true);
    await markSeen();
    setStoredLinkedGrantId(vault.grantId);
    router.replace("/dashboard");
  }

  async function ownVault() {
    setSaving(true);
    await markSeen();
    router.replace("/onboarding?start=family");
  }

  if (loading) return <main className="lf-setup"><div className="lf-setup-card"><p className="lf-setup-help">Getting things ready…</p></div></main>;

  const lead = vaults.length === 1
    ? `${firstWord(vaults[0].ownerName)} has asked you to help with their Vault.`
    : `${vaults.length} people have asked you to help with their Vaults.`;

  return (
    <main className="lf-setup">
      <div className="lf-setup-card">
        <div className="lf-setup-top">
          {screen === "shared" ? (
            <button type="button" className="lf-setup-back" onClick={() => setScreen("you")}><Icon name="arrow_back" size={20} />Back</button>
          ) : <span className="lf-setup-brand"><Icon name="shield" size={20} />Legacy Fortress</span>}
        </div>
        <div className="lf-setup-steps">
          <span className="lf-setup-steplabel">Step {screen === "you" ? 1 : 2} of 2</span>
          <div className="lf-setup-progress" aria-hidden="true"><span style={{ width: screen === "you" ? "50%" : "100%" }} /></div>
        </div>

        {screen === "you" ? (
          <form className="lf-setup-body" onSubmit={(event) => { event.preventDefault(); void saveYou(); }}>
            <h1 ref={headingRef} tabIndex={-1}>Welcome{firstName ? `, ${firstName}` : ""}</h1>
            <p className="lf-setup-help">{lead} Please check your details, so they know it’s you.</p>
            <label className="lf-setup-field"><span>First name</span>
              <input value={firstName} onChange={(event) => setFirstName(event.target.value)} autoComplete="given-name" required />
            </label>
            <label className="lf-setup-field"><span>Last name</span>
              <input value={lastName} onChange={(event) => setLastName(event.target.value)} autoComplete="family-name" required />
            </label>
            <label className="lf-setup-field"><span>Mobile number <small>(optional)</small></span>
              <input type="tel" inputMode="tel" value={mobile} onChange={(event) => setMobile(event.target.value)} autoComplete="tel" />
              <small className="lf-setup-hint">So we can send you a security code. We never share it.</small>
            </label>
            <button type="submit" className="lf-setup-primary" disabled={saving}>{saving ? "Saving…" : "Continue"}</button>
          </form>
        ) : (
          <div className="lf-setup-body">
            <h1 ref={headingRef} tabIndex={-1}>What you can see</h1>
            <p className="lf-setup-help">You’ll only see what each person chooses to share with you, and you can’t change their records.</p>
            <div className="lf-setup-answers" role="list">
              {vaults.map((vault) => (
                <button key={vault.grantId} type="button" role="listitem" className="lf-setup-choice" onClick={() => void open(vault)} disabled={saving}>
                  <Icon name="shield_person" size={28} />
                  <span><strong>Open {firstWord(vault.ownerName)}’s Vault</strong><small>{[vault.relationship, getLinkedFortressAccessLabel(vault)].filter(Boolean).join(" · ")}</small></span>
                  <Icon name="chevron_right" size={22} />
                </button>
              ))}
            </div>
            <p className="lf-setup-hint">Helping someone is free.</p>
            <button type="button" className="lf-setup-quiet" onClick={() => void ownVault()} disabled={saving}>Want a Vault of your own? Set it up</button>
          </div>
        )}
        {status ? <p className="lf-setup-status" role="alert">{status}</p> : null}
      </div>
    </main>
  );
}
