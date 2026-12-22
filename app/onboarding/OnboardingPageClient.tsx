"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { PERSONALISE_PURPOSE, saveOfferChoices } from "@/lib/marketing/consent";
import Icon from "../../components/ui/Icon";
import { bootstrapAuthenticatedUser } from "../../lib/auth/bootstrap";
import { supabase } from "../../lib/supabaseClient";
import { waitForActiveUser } from "../../lib/auth/session";
import { getOrCreateOnboardingState, getTermsAcceptanceState, isCurrentTermsAcceptance, saveOnboardingState, saveTermsAcceptance } from "../../lib/onboarding";
import { loadVaultPreferences, saveVaultPreferences, type VaultPreferences } from "../../lib/vaultPreferences";
import type { OnboardingStepId } from "../../config/onboarding.config";
import { loadProfileWorkspace, saveProfileWorkspace, type LoadedProfileWorkspace } from "../../lib/profile/workspace";
import { syncCanonicalContact } from "../../lib/contacts/canonicalContacts";
import { loadBillingStatus, startCheckout, type BillingStatus } from "../../lib/billing/client";
import { applyPartnerTheme, loadPartnerBrandOnce } from "../../components/partners/PartnerBrand";
import { sceneImage, type PartnerBrand } from "../../lib/partners/branding";
import { KEEP_AREAS, nextStepsFor, personRole, canBeTold, type KeepArea, type SetupPerson } from "../../lib/onboarding/peopleFirst";

// People-first set-up (owner, 20 Dec 2026; replaces the 10 Nov money-first set-up). Five short screens: You, Your
// family, Who helps, What to keep safe, Ready. Every screen can be skipped, and "Skip set-up" is always top right.
// People are saved as contacts as you go, but nobody is told anything until "Let them know" is confirmed on Ready,
// and telling someone never gives them access: that stays a separate choice in People.
type Step = "you" | "family" | "helpers" | "keep" | "ready" | "noticed";
const ORDER: Step[] = ["you", "family", "helpers", "keep", "ready"];
const COMPLETED_STEPS: OnboardingStepId[] = ["identity", "verification", "consent", "personal_details", "vault_categories", "guided_tour", "complete"];

const PARTNER_WORDS = ["Wife", "Husband", "Partner", "Civil partner"];
const CHILD_WORDS = ["Daughter", "Son", "Child"];
const OTHER_WORDS = ["Mother", "Father", "Sister", "Brother", "Grandchild", "Friend", "Other"];

let nextKey = 0;
const newPerson = (kind: SetupPerson["kind"], relationship: string): SetupPerson => ({
  key: `p${++nextKey}`, kind, name: "", relationship, email: "", phone: "", under18: false, tell: false, helps: false, executor: false, contactId: null,
});

export default function OnboardingPageClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [step, setStep] = useState<Step>("you");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [mobile, setMobile] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [nameKnown, setNameKnown] = useState(false);
  const [people, setPeople] = useState<SetupPerson[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [keep, setKeep] = useState<KeepArea[]>([]);
  const [billing, setBilling] = useState<BillingStatus | null>(null);
  // Partner customers see their firm's name and colours through set-up (owner, 21 Dec 2026).
  const [brand, setBrand] = useState<PartnerBrand | null>(null);
  // Registered from a "Let them know" email: a short welcome first; their own Vault stays optional.
  const [fromNotice, setFromNotice] = useState(false);
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  // Offer choices at sign-up (owner, 6 Dec 2026): both unticked; the same choices as Settings › Offers and updates.
  const [personaliseOffers, setPersonaliseOffers] = useState(false);
  const personaliseBefore = useRef<boolean | null>(null);
  const preferencesRef = useRef<VaultPreferences | null>(null);
  const profileRef = useRef<LoadedProfileWorkspace | null>(null);
  const userIdRef = useRef("");
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    let mounted = true;
    async function load() {
      const user = await waitForActiveUser(supabase, { attempts: 5, delayMs: 150 });
      if (!user) {
        router.replace("/sign-in");
        return;
      }
      await bootstrapAuthenticatedUser(supabase, { userId: user.id });
      const onboarding = await getOrCreateOnboardingState(supabase, user.id);
      // Help › Set up with me (?again=1) lets someone who has finished set-up go through the guide again.
      if (onboarding.is_completed && searchParams.get("again") !== "1") {
        router.replace("/dashboard");
        return;
      }
      const [preferences, profile, plan, partnerBrand] = await Promise.all([
        loadVaultPreferences(supabase, user.id),
        loadProfileWorkspace(supabase, { userId: user.id, baseEmail: user.email ?? "" }).catch(() => null),
        loadBillingStatus().catch(() => null),
        loadPartnerBrandOnce(),
      ]);
      if (!mounted) return;
      setBrand(partnerBrand);
      applyPartnerTheme(partnerBrand);
      let noticeFlag = false;
      try { noticeFlag = window.localStorage.getItem("lf:from-notice") === "1"; } catch { /* optional */ }
      setFromNotice(searchParams.get("from") === "notice" || noticeFlag);
      userIdRef.current = user.id;
      preferencesRef.current = preferences;
      profileRef.current = profile;
      setBilling(plan);
      // Offer choices already made (e.g. in Settings) are shown as they are, not reset.
      const [savedOffers, savedPersonalise] = await Promise.all([
        supabase.from("marketing_preferences").select("marketing_opt_in").eq("user_id", user.id).maybeSingle(),
        supabase.from("privacy_consents").select("status").eq("user_id", user.id).eq("purpose", PERSONALISE_PURPOSE).order("captured_at", { ascending: false }).limit(1).maybeSingle(),
      ]);
      if (!mounted) return;
      const personaliseStatus = (savedPersonalise.data as { status?: string } | null)?.status ?? null;
      personaliseBefore.current = personaliseStatus === null ? null : personaliseStatus === "given";
      setMarketingOptIn(Boolean((savedOffers.data as { marketing_opt_in?: boolean } | null)?.marketing_opt_in ?? onboarding.marketing_opt_in));
      setPersonaliseOffers(personaliseStatus === "given");
      const first = profile?.form.first_name || String(user.user_metadata?.first_name ?? user.user_metadata?.given_name ?? "");
      const last = profile?.form.last_name || String(user.user_metadata?.last_name ?? user.user_metadata?.family_name ?? "");
      setFirstName(first.trim());
      setLastName(last.trim());
      setMobile(profile?.form.mobile_number ?? "");
      setBirthDate(profile?.form.date_of_birth ?? "");
      setNameKnown(Boolean(first.trim() && last.trim()));
      // Back from the tour (?step=welcome), or a linked person starting their own Vault (?start=family): with the name
      // and terms already done, pick up at Your family.
      const resume = searchParams.get("step") === "welcome" || searchParams.get("start") === "family";
      if (resume && first.trim() && last.trim() && isCurrentTermsAcceptance(await getTermsAcceptanceState(supabase, user.id).catch(() => null))) {
        if (!mounted) return;
        setStep("family");
      }
      setLoading(false);
    }
    void load();
    return () => { mounted = false; };
  }, [router, searchParams]);

  // Move focus to each new screen's heading so screen readers announce it.
  useEffect(() => {
    if (!loading) headingRef.current?.focus();
  }, [step, loading]);

  async function activeUserOrSignIn() {
    const user = await waitForActiveUser(supabase, { attempts: 4, delayMs: 120 });
    if (!user) router.replace("/sign-in");
    return user;
  }

  // Continuing or skipping from the first screen is the terms acceptance ("By continuing or skipping, you agree…").
  async function saveYou(userId: string) {
    await saveTermsAcceptance(supabase, userId, { accepted: true, source: "onboarding" });
    // Remember what was saved, so going Back and changing it records the change (security review, 6 Dec 2026).
    const offerChoices = await saveOfferChoices(supabase, userId, { offers: marketingOptIn, personalise: personaliseOffers, previousPersonalise: personaliseBefore.current, source: "onboarding" });
    if (!offerChoices.ok) throw new Error("Your offer choices couldn't be saved. Please try again.");
    personaliseBefore.current = offerChoices.personalise;
    const profile = profileRef.current;
    const next = { first_name: firstName.trim(), last_name: lastName.trim(), mobile_number: mobile.trim(), date_of_birth: birthDate };
    if (profile && next.first_name && next.last_name && (Object.keys(next) as Array<keyof typeof next>).some((key) => (profile.form[key] ?? "") !== next[key])) {
      await saveProfileWorkspace(supabase, { userId, form: { ...profile.form, ...next }, support: profile.support });
      profileRef.current = { ...profile, form: { ...profile.form, ...next } };
    }
  }

  async function continueFromYou() {
    setStatus("");
    if (!firstName.trim() || !lastName.trim()) {
      setStatus("Please add your first and last name, or tap Skip set-up.");
      return;
    }
    if (birthDate && (Date.parse(birthDate) > Date.now() || Date.parse(birthDate) < Date.parse("1900-01-01"))) {
      setStatus("Please check your date of birth.");
      return;
    }
    await run(async (userId) => { await saveYou(userId); setStep(fromNotice ? "noticed" : "family"); });
  }

  // People are saved when leaving a screen, so Back and forth never makes duplicates (the contact id is kept).
  async function savePeople(userId: string) {
    const saved: SetupPerson[] = [];
    for (const person of people) {
      if (!person.name.trim()) continue;
      const contact = await syncCanonicalContact(supabase, {
        ownerUserId: userId,
        existingContactId: person.contactId,
        fullName: person.name.trim(),
        email: person.email.trim() || null,
        phone: person.phone.trim() || null,
        relationship: person.relationship,
        contactRole: personRole(person),
        sourceType: "manual",
      });
      saved.push({ ...person, contactId: contact.id });
    }
    setPeople(saved);
  }

  async function run(work: (userId: string) => Promise<void>) {
    setSaving(true);
    try {
      const user = await activeUserOrSignIn();
      if (!user) return;
      await work(user.id);
    } catch (error) {
      setStatus(`Could not save that: ${error instanceof Error ? error.message : "Unknown error"}`);
    } finally {
      setSaving(false);
    }
  }

  function goNext(from: Step) {
    setStatus("");
    setEditing(null);
    const next = ORDER[ORDER.indexOf(from) + 1];
    if (from === "family" || from === "helpers") {
      const missing = people.find((person) => !person.name.trim() && (person.email || person.phone));
      if (missing) { setStatus("Please add a name for everyone, or remove them."); return; }
      const badEmail = people.find((person) => person.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(person.email.trim()));
      if (badEmail) { setStatus(`Please check the email address for ${badEmail.name || "this person"}.`); return; }
      void run(async (userId) => { await savePeople(userId); setStep(next); });
      return;
    }
    setStep(next);
  }

  // "Skip set-up" is the same everywhere: straight to Home with all 8 areas.
  async function skipSetUp() {
    setStatus("");
    if (step === "you") {
      try {
        const user = await activeUserOrSignIn();
        if (!user) return;
        setSaving(true);
        await saveYou(user.id);
      } catch (error) {
        setStatus(`Could not save that: ${error instanceof Error ? error.message : "Unknown error"}`);
        setSaving(false);
        return;
      }
    }
    await finish("/dashboard", false);
  }

  async function finish(destination: string, tell: boolean, card = false) {
    setStatus("");
    setSaving(true);
    try {
      const user = await activeUserOrSignIn();
      if (!user) return;
      await saveVaultPreferences(supabase, user.id, preferencesRef.current ?? await loadVaultPreferences(supabase, user.id));
      await saveOnboardingState(supabase, user.id, {
        current_step: "complete",
        completed_steps: COMPLETED_STEPS,
        is_completed: true,
        terms_accepted: true,
        marketing_opt_in: marketingOptIn,
      });
      const toTell = tell ? people.filter((person) => person.tell && canBeTold(person) && person.contactId).map((person) => person.contactId as string) : [];
      if (toTell.length) {
        const { data } = await supabase.auth.getSession();
        await fetch("/api/onboarding/let-them-know", {
          method: "POST",
          headers: { Authorization: `Bearer ${data.session?.access_token ?? ""}`, "Content-Type": "application/json" },
          body: JSON.stringify({ contactIds: toTell }),
        }).catch(() => null);
      }
      if (card) {
        const problem = await startCheckout("month", destination);
        if (problem) { setStatus(`${problem} Your Vault is ready; you can add a card later from Home.`); setSaving(false); }
        return;
      }
      try { window.localStorage.removeItem("lf:from-notice"); } catch { /* optional */ }
      router.replace(destination);
    } catch (error) {
      setStatus(`Could not finish setting up: ${error instanceof Error ? error.message : "Unknown error"}`);
      setSaving(false);
    }
  }

  // Finish set-up (and send any "Let them know" emails), then open secure payment; back to Home afterwards.
  async function finishWithCard() {
    await finish("/dashboard", true, true);
  }

  function update(key: string, change: Partial<SetupPerson>) {
    setPeople((current) => current.map((person) => person.key === key ? { ...person, ...change } : person));
  }
  function add(kind: SetupPerson["kind"], relationship: string, helps = false) {
    const person = { ...newPerson(kind, relationship), helps };
    setPeople((current) => [...current, person]);
    setEditing(person.key);
  }
  // A partner customer's firm, offered as someone to help with their finances. Saved like anyone else, only if chosen.
  function addAdviser() {
    if (!brand) return;
    const person: SetupPerson = { ...newPerson("helper", "Financial adviser"), name: brand.displayName, email: brand.supportEmail ?? "", phone: brand.supportPhone ?? "", helps: true };
    setPeople((current) => [...current, person]);
  }

  function remove(person: SetupPerson) {
    // A person already saved as a contact stays in People; set-up only forgets them here.
    setPeople((current) => current.filter((item) => item.key !== person.key));
    if (editing === person.key) setEditing(null);
  }

  if (loading) {
    return (
      <main className="lf-setup">
        <div className="lf-setup-card"><p className="lf-setup-help">Getting your Vault ready…</p></div>
      </main>
    );
  }

  const index = Math.max(0, ORDER.indexOf(step));
  const adviserAdded = Boolean(brand && people.some((person) => person.name === brand.displayName));
  const partners = people.filter((person) => person.kind === "partner");
  const children = people.filter((person) => person.kind === "child");
  const others = people.filter((person) => person.kind === "other");
  const named = people.filter((person) => person.name.trim());
  const helpers = named.filter((person) => person.helps);
  const told = named.filter((person) => person.tell && canBeTold(person));
  const steps = nextStepsFor(keep);
  const showTrial = Boolean(billing && billing.plan === "free" && billing.source !== "partner" && billing.trialAvailable);
  // Card optional (owner, 20 Dec 2026): direct customers can add a card now, or use 10 records free first.
  const freeAllowance = Number(billing?.freeAllowance ?? 0);

  const personForm = (person: SetupPerson, words: string[]) => (
    <div key={person.key} className="lf-setup-person-form" role="group" aria-label={person.name || "New person"}>
      <label className="lf-setup-field"><span>Name</span>
        <input value={person.name} onChange={(event) => update(person.key, { name: event.target.value })} autoComplete="off" autoFocus />
      </label>
      <label className="lf-setup-field"><span>Relationship</span>
        <select value={person.relationship} onChange={(event) => update(person.key, { relationship: event.target.value })}>
          {words.map((word) => <option key={word} value={word}>{word}</option>)}
        </select>
      </label>
      {person.kind === "child" ? (
        <label className="lf-setup-check"><input type="checkbox" checked={person.under18} onChange={(event) => update(person.key, { under18: event.target.checked, tell: event.target.checked ? false : person.tell })} /> <span>Under 18</span></label>
      ) : null}
      {person.under18 ? null : <>
        <label className="lf-setup-field"><span>Email <small>(optional)</small></span>
          <input type="email" inputMode="email" value={person.email} onChange={(event) => update(person.key, { email: event.target.value })} autoComplete="off" />
        </label>
        <label className="lf-setup-field"><span>Mobile <small>(optional)</small></span>
          <input type="tel" inputMode="tel" value={person.phone} onChange={(event) => update(person.key, { phone: event.target.value })} autoComplete="off" />
        </label>
      </>}
      <div className="lf-setup-person-actions">
        <button type="button" className="lf-setup-quiet" onClick={() => remove(person)}>Remove</button>
        <button type="button" className="lf-setup-secondary" onClick={() => setEditing(null)} disabled={!person.name.trim()}>Done</button>
      </div>
    </div>
  );

  const personRow = (person: SetupPerson, words: string[]) => editing === person.key ? personForm(person, words) : (
    <div key={person.key} className="lf-setup-person">
      <Icon name="person" size={24} />
      <span><strong>{person.name || "New person"}</strong><small>{[person.relationship, person.under18 ? "Under 18" : person.email || person.phone].filter(Boolean).join(" · ")}</small></span>
      <button type="button" className="lf-setup-link" onClick={() => setEditing(person.key)} aria-label={`Change ${person.name}`}>Change</button>
    </div>
  );

  const question = (title: string, help: string, list: SetupPerson[], words: string[], kind: SetupPerson["kind"], addLabel: string, many: boolean) => (
    <section className="lf-setup-question" aria-label={title}>
      <h2>{title}</h2>
      <p className="lf-setup-help">{help}</p>
      {list.map((person) => personRow(person, words))}
      {many || !list.length ? (
        <button type="button" className="lf-setup-add" onClick={() => add(kind, words[0])}><Icon name="person_add" size={22} />{addLabel}</button>
      ) : null}
    </section>
  );

  return (
    <main className="lf-setup">
      <div className="lf-setup-frame">
      {/* Laptops and tablets only: a short reassurance beside the card. Phones show the card alone. */}
      <aside className="lf-setup-aside" aria-label="About your Vault">
        {brand ? (
          <span className="lf-setup-aside-brand lf-setup-partner">{brand.logoUrl ? <img src={brand.logoUrl} alt="" /> : <Icon name="shield" size={24} />}{brand.displayName}</span>
        ) : <span className="lf-setup-aside-brand"><Icon name="shield" size={24} />Legacy Fortress</span>}
        {brand?.scene ? <img className="lf-setup-aside-scene" src={sceneImage(brand.scene)} alt="" /> : null}
        <p className="lf-setup-aside-title">Everything your family will need, in one safe place.</p>
        <ul>
          <li><Icon name="lock" size={22} /><span>Private to you. Nothing is shared until you choose.</span></li>
          <li><Icon name="schedule" size={22} /><span>About 5 minutes. Skip any step, or skip set-up.</span></li>
          <li><Icon name="group" size={22} /><span>Nobody is told anything until you say so.</span></li>
        </ul>
        {brand ? <p className="lf-setup-powered">Powered by Legacy Fortress</p> : null}
      </aside>
      <div className="lf-setup-card">
        <div className="lf-setup-top">
          {index > 0 && !saving ? (
            <button type="button" className="lf-setup-back" onClick={() => { setStatus(""); setEditing(null); setStep(ORDER[index - 1]); }}>
              <Icon name="arrow_back" size={20} />Back
            </button>
          ) : <span className="lf-setup-brand">{brand?.logoUrl ? <img src={brand.logoUrl} alt="" /> : <Icon name="shield" size={20} />}{brand ? brand.displayName : "Legacy Fortress"}</span>}
          {step !== "ready" && step !== "noticed" ? (
            <button type="button" className="lf-setup-skip" onClick={() => void skipSetUp()} disabled={saving}>Skip set-up</button>
          ) : null}
        </div>
        {step === "noticed" ? null : <div className="lf-setup-steps">
          <span className="lf-setup-steplabel">Step {index + 1} of {ORDER.length}</span>
          <div className="lf-setup-progress" aria-hidden="true"><span style={{ width: `${Math.round(((index + 1) / ORDER.length) * 100)}%` }} /></div>
        </div>}

        {step === "you" ? (
          <form className="lf-setup-body" onSubmit={(event) => { event.preventDefault(); void continueFromYou(); }}>
            {searchParams.get("required") === "1" ? <p className="lf-setup-help">Just a minute of set-up before you go in.</p> : null}
            {brand ? <p className="lf-setup-help">Set up with <strong>{brand.displayName}</strong>.</p> : null}
            <h1 ref={headingRef} tabIndex={-1}>{nameKnown ? "Let’s start with you" : "What’s your name?"}</h1>
            <p className="lf-setup-help">{fromNotice
              ? "Someone you know has added you in Legacy Fortress. Tell us your name so they can recognise you."
              : "We use your name on your Vault and in emails to you."}</p>
            {/* TEST and live refuse to show pages inside other pages (X-Frame-Options: DENY), so the tour opens as its own page with a way back. */}
            <a className="lf-setup-tour" href="/how-it-works?from=setup"><Icon name="play_circle" size={22} />New here? Watch a 1-minute tour first</a>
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
            <label className="lf-setup-field"><span>Date of birth <small>(optional)</small></span>
              <input type="date" value={birthDate} max={new Date().toISOString().slice(0, 10)} onChange={(event) => setBirthDate(event.target.value)} autoComplete="bday" />
              <small className="lf-setup-hint">It helps us show the right guidance, such as on inheritance tax.</small>
            </label>
            <fieldset className="lf-setup-offers">
              <legend>Offers and updates</legend>
              <label><input type="checkbox" checked={marketingOptIn} onChange={(event) => setMarketingOptIn(event.target.checked)} /> <span>Send me offers, for example from trusted Will writers</span></label>
              <label className={marketingOptIn ? "" : "is-off"}><input type="checkbox" checked={marketingOptIn && personaliseOffers} disabled={!marketingOptIn} onChange={(event) => setPersonaliseOffers(event.target.checked)} /> <span>Use my Vault details to personalise offers. Nobody at Legacy Fortress sees your records, and providers never get them.</span></label>
              <small>You can change these at any time in Settings.</small>
            </fieldset>
            <button type="submit" className="lf-setup-primary" disabled={saving}>{saving ? "Saving…" : "Continue"}</button>
            <p className="lf-setup-legal">
              By continuing or skipping, you agree to our <Link href="/terms">Terms</Link> and <Link href="/privacy">Privacy policy</Link>.
            </p>
          </form>
        ) : null}

        {step === "family" ? (
          <div className="lf-setup-body">
            <h1 ref={headingRef} tabIndex={-1}>Who’s in your family?</h1>
            <p className="lf-setup-help">Add the people who matter most. Adding someone doesn’t share anything or send them anything.</p>
            {question("Your partner", "A wife, husband or partner.", partners, PARTNER_WORDS, "partner", "Add my partner", false)}
            {question("Your children", "Add each one. Email and mobile are optional.", children, CHILD_WORDS, "child", children.length ? "Add another child" : "Add a child", true)}
            {question("Anyone else close to you", "A parent, brother or sister, or a close friend.", others, OTHER_WORDS, "other", "Add someone", true)}
            <button type="button" className="lf-setup-primary" onClick={() => goNext("family")} disabled={saving}>{saving ? "Saving…" : "Continue"}</button>
            <button type="button" className="lf-setup-quiet" onClick={() => { setPeople((current) => current.filter((person) => person.contactId)); setEditing(null); setStep("helpers"); }} disabled={saving}>Skip this step</button>
          </div>
        ) : null}

        {step === "helpers" ? (
          <div className="lf-setup-body">
            <h1 ref={headingRef} tabIndex={-1}>Who should help if something happens to you?</h1>
            <p className="lf-setup-help">Usually the executors named in your Will, or someone you’d want to sort things out. Nothing is shared with them now, and you can change this at any time.</p>
            <div className="lf-setup-answers" role="group" aria-label="Who should help">
              {named.filter((person) => !person.under18).map((person) => (
                <div key={person.key} className="lf-setup-helper">
                  <button type="button" className="lf-setup-choice lf-setup-tick" aria-pressed={person.helps} onClick={() => update(person.key, { helps: !person.helps, executor: person.helps ? false : person.executor })}>
                    <Icon name="person" size={28} />
                    <span><strong>{person.name}</strong><small>{person.relationship}</small></span>
                    <Icon name={person.helps ? "check_box" : "check_box_outline_blank"} size={26} />
                  </button>
                  {person.helps ? (
                    <label className="lf-setup-check lf-setup-executor"><input type="checkbox" checked={person.executor} onChange={(event) => update(person.key, { executor: event.target.checked })} /> <span>Named as an executor in my Will</span></label>
                  ) : null}
                </div>
              ))}
            </div>
            {people.filter((person) => person.kind === "helper").filter((person) => editing === person.key || !person.name.trim()).map((person) => personForm(person, ["Friend", "Solicitor", "Accountant", "Financial adviser", "Other"]))}
            {brand && !adviserAdded && (brand.supportEmail || brand.supportPhone) ? (
              <button type="button" className="lf-setup-choice" onClick={addAdviser}>
                <Icon name="support_agent" size={28} />
                <span><strong>{brand.displayName}</strong><small>Add as someone to help with your finances</small></span>
                <Icon name="add" size={22} />
              </button>
            ) : null}
            <button type="button" className="lf-setup-add" onClick={() => add("helper", "Friend", true)}><Icon name="person_add" size={22} />Add someone else</button>
            <button type="button" className="lf-setup-primary" onClick={() => goNext("helpers")} disabled={saving}>{saving ? "Saving…" : helpers.length ? "Continue" : "I’m not sure yet"}</button>
          </div>
        ) : null}

        {step === "keep" ? (
          <div className="lf-setup-body">
            <h1 ref={headingRef} tabIndex={-1}>What would you like to keep in your Vault?</h1>
            <p className="lf-setup-help">Tick what applies. We’ll turn these into a short list for you – nothing to do now.</p>
            <div className="lf-setup-areas" role="group" aria-label="What would you like to keep in your Vault?">
              {KEEP_AREAS.map((area) => (
                <button key={area.key} type="button" className="lf-setup-choice lf-setup-tick lf-setup-area" aria-pressed={keep.includes(area.key)} onClick={() => setKeep((current) => current.includes(area.key) ? current.filter((item) => item !== area.key) : [...current, area.key])}>
                  <Icon name={area.icon} size={24} />
                  <span><strong>{area.title}</strong><small>{area.help}</small></span>
                  <Icon name={keep.includes(area.key) ? "check_box" : "check_box_outline_blank"} size={24} />
                </button>
              ))}
            </div>
            <button type="button" className="lf-setup-primary" onClick={() => goNext("keep")}>Continue</button>
            <button type="button" className="lf-setup-quiet" onClick={() => { setKeep([]); setStep("ready"); }}>Skip this step</button>
          </div>
        ) : null}

        {step === "ready" ? (
          <div className="lf-setup-body">
            <h1 ref={headingRef} tabIndex={-1}>Your Vault is ready{firstName ? `, ${firstName}` : ""}</h1>
            {named.length ? (
              <section className="lf-setup-question" aria-label="Your people">
                <h2>Your people</h2>
                {named.map((person) => (
                  <div key={person.key} className="lf-setup-person">
                    <Icon name="person" size={24} />
                    <span><strong>{person.name}</strong><small>{[person.relationship, person.executor ? "Executor" : person.helps ? "Helps" : ""].filter(Boolean).join(" · ")}</small></span>
                    {canBeTold(person) ? (
                      <label className="lf-setup-switch"><input type="checkbox" role="switch" checked={person.tell} onChange={(event) => update(person.key, { tell: event.target.checked })} /> <span>Let them know</span></label>
                    ) : null}
                  </div>
                ))}
                <p className="lf-setup-hint">{told.length
                  ? `${told.length === 1 ? "1 person" : `${told.length} people`} will get a short email saying they’ve been named as your executor, asked to help, or added as family, and inviting them to register. It doesn’t name you or share anything.`
                  : "Nobody will be told anything. You can let people know later from People."}</p>
              </section>
            ) : null}
            <section className="lf-setup-question" aria-label="Your next steps">
              <h2>Your next steps</h2>
              {steps.map((item) => (
                <button key={item.href} type="button" className="lf-setup-choice" disabled={saving} onClick={() => void finish(item.href, true)}>
                  <Icon name={item.icon} size={26} />
                  <span><strong>{item.title}</strong><small>{item.help}</small></span>
                  <Icon name="chevron_right" size={22} />
                </button>
              ))}
            </section>
            {showTrial && freeAllowance > 0 ? (
              <section className="lf-setup-question" aria-label="Your plan">
                <h2>Add a card now, or later</h2>
                <p className="lf-setup-help">You can add up to {freeAllowance} records free without a card. Add a card to start your 14-day free trial: then £4.95 a month or £49.50 a year. Cancel any time.</p>
                <button type="button" className="lf-setup-secondary" onClick={() => void finishWithCard()} disabled={saving}>Add a card and start my free trial</button>
              </section>
            ) : showTrial ? (
              <p className="lf-setup-note"><Icon name="workspace_premium" size={22} /><span>Your own Vault is part of Premium. Start a 14-day free trial when you add your first record: £4.95 a month or £49.50 a year after that.</span></p>
            ) : null}
            <button type="button" className="lf-setup-primary" onClick={() => void finish("/dashboard", true)} disabled={saving}>{saving ? "Opening your Vault…" : "Go to my Vault"}</button>
          </div>
        ) : null}

        {step === "noticed" ? (
          <div className="lf-setup-body">
            <h1 ref={headingRef} tabIndex={-1}>You’re all set{firstName ? `, ${firstName}` : ""}</h1>
            <p className="lf-setup-help">When the person who added you shares something with you, we’ll email you and it will appear when you sign in. Nothing is shared until they choose.</p>
            <p className="lf-setup-help">You can also keep your own important records and wishes in a Vault of your own.</p>
            <button type="button" className="lf-setup-primary" onClick={() => void finish("/dashboard", false)} disabled={saving}>{saving ? "Opening…" : "Done for now"}</button>
            <button type="button" className="lf-setup-quiet" onClick={() => { setStatus(""); setStep("family"); }} disabled={saving}>Set up my own Vault too</button>
          </div>
        ) : null}

        {status ? <p className="lf-setup-status" role="alert">{status}</p> : null}
      </div>
      </div>
    </main>
  );
}
