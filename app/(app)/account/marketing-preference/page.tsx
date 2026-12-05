"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { SettingsCard, SettingsPageShell, StatusNote, primaryBtn } from "../../components/settings/SettingsPrimitives";
import { supabase } from "../../../../lib/supabaseClient";
import { getSafeUserData } from "../../../../lib/auth/requireActiveUser";
import { PERSONALISE_NOTICE_VERSION, PERSONALISE_PURPOSE } from "../../../../lib/marketing/consent";

export default function MarketingPreferencePage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [marketingAllowed, setMarketingAllowed] = useState(false);
  // "Use my Vault details to personalise offers" (owner, 5 Dec 2026): off by default, its own consent record.
  const [personalise, setPersonalise] = useState(false);
  const [savedPersonalise, setSavedPersonalise] = useState(false);

  useEffect(() => {
    let mounted = true;

    async function load() {
      setLoading(true);
      const { data: userData, error: authError } = await getSafeUserData(supabase);
      if (authError || !userData.user) {
        router.replace("/signin");
        return;
      }

      const { data } = await supabase
        .from("marketing_preferences")
        .select("marketing_opt_in")
        .eq("user_id", userData.user.id)
        .maybeSingle();

      if (mounted && data) {
        setMarketingAllowed(Boolean((data as { marketing_opt_in?: boolean | null }).marketing_opt_in));
      }
      const consent = await supabase
        .from("privacy_consents")
        .select("status")
        .eq("user_id", userData.user.id)
        .eq("purpose", PERSONALISE_PURPOSE)
        .order("captured_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (mounted) {
        const given = (consent.data as { status?: string } | null)?.status === "given";
        setPersonalise(given);
        setSavedPersonalise(given);
      }
      if (mounted) setLoading(false);
    }

    void load();
    return () => {
      mounted = false;
    };
  }, [router]);

  const save = async () => {
    setSaving(true);
    setStatus("");

    const { data: userData, error: authError } = await getSafeUserData(supabase);
    if (authError || !userData.user) {
      router.replace("/signin");
      return;
    }

    const { error } = await supabase.from("marketing_preferences").upsert(
      {
        user_id: userData.user.id,
        marketing_opt_in: marketingAllowed,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" },
    );

    let consentError: string | null = null;
    const wantPersonalise = marketingAllowed && personalise;
    if (!error && wantPersonalise !== savedPersonalise) {
      const now = new Date().toISOString();
      const consent = await supabase.from("privacy_consents").insert({
        user_id: userData.user.id,
        purpose: PERSONALISE_PURPOSE,
        channel: "email",
        status: wantPersonalise ? "given" : "withdrawn",
        notice_version: PERSONALISE_NOTICE_VERSION,
        notice_reference: "account/marketing-preference",
        source: "settings",
        withdrawn_at: wantPersonalise ? null : now,
      });
      consentError = consent.error?.message ?? null;
      if (!consentError) { setSavedPersonalise(wantPersonalise); setPersonalise(wantPersonalise); }
    }
    setSaving(false);
    setStatus(error || consentError ? "Your choice could not be saved. Please try again." : "Saved.");
  };

  return (
    <SettingsPageShell title="Offers and updates" subtitle="Choose whether we send you offers. Both are off unless you turn them on, and you can change them at any time.">
      <SettingsCard title="Your choices" description="Every offer email also has an unsubscribe link.">
        {loading ? <div style={{ color: "var(--lf-text-secondary)" }}>Loading...</div> : null}
        <label style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
          <input type="checkbox" checked={marketingAllowed} onChange={(e) => setMarketingAllowed(e.target.checked)} />
          <span style={{ fontSize: 14 }}><strong>Send me offers</strong><br />Occasional emails about Legacy Fortress and trusted providers, such as Will writers.</span>
        </label>
        <label style={{ display: "flex", alignItems: "flex-start", gap: 10, opacity: marketingAllowed ? 1 : 0.55 }}>
          <input type="checkbox" checked={marketingAllowed && personalise} disabled={!marketingAllowed} onChange={(e) => setPersonalise(e.target.checked)} />
          <span style={{ fontSize: 14 }}><strong>Use my Vault details to personalise offers</strong><br />For example, whether you have a Will recorded, or the rough size of your estate, so offers fit you. Nobody at Legacy Fortress sees your records, and your details are never given to providers.</span>
        </label>
        <button type="button" style={primaryBtn} disabled={saving || loading} onClick={() => void save()}>
          {saving ? "Saving..." : "Save"}
        </button>
        <StatusNote message={status} />
      </SettingsCard>
    </SettingsPageShell>
  );
}
