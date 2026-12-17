"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Icon from "../../../components/ui/Icon";
import { getSafeUserData } from "../../../lib/auth/requireActiveUser";
import { supabase } from "../../../lib/supabaseClient";
import { loadProfileIdentityChip } from "../../../lib/profile/workspace";

const GROUPS = [
  { title: "Account", items: [
    { href: "/identity/verify?next=%2Fsettings", icon: "verified_user", label: "Check my ID", description: "Only needed if you’re named in someone else’s Vault" },
    { href: "/account/security", icon: "lock", label: "Security", description: "Your password, sign-in codes and devices" },
    { href: "/account/billing", icon: "receipt_long", label: "Billing and account", description: "Your plan and how you pay" },
  ] },
  { title: "Preferences", items: [
    { href: "/account/my-vault", icon: "apps", label: "My Vault", description: "Choose which areas you see" },
    { href: "/estate-summary", icon: "account_balance_wallet", label: "Estate summary", description: "What you own and owe, with Excel and CSV downloads" },
    { href: "/account/executor-pack", icon: "print", label: "Executor pack", description: "Print a summary of your Vault to keep with your Will" },
    { href: "/executor-letters", icon: "mail", label: "Letters for your executor", description: "A ready-to-send letter for each bank, pension and insurer" },
    { href: "/account/recently-deleted", icon: "delete", label: "Recently deleted", description: "Restore something you deleted in the last 30 days" },
    { href: "/account/appearance", icon: "palette", label: "Appearance", description: "Light, dark or match this device" },
    { href: "/account/accessibility", icon: "accessibility_new", label: "Accessibility", description: "Bigger text, stronger contrast and read aloud" },
    { href: "/account/communications-preferences", icon: "mail", label: "Communications", description: "Choose how we contact you" },
    { href: "/account/marketing-preference", icon: "campaign", label: "Offers and updates", description: "Off unless you turn it on" },
    { href: "/account/reminder-preferences", icon: "notifications", label: "Notifications and reminders", description: "Choose when we remind you" },
  ] },
  { title: "Legal", items: [
    { href: "/account/terms", icon: "description", label: "Terms and conditions", description: "Read the terms of your account" },
    { href: "/settings/my-records", icon: "download", label: "Download my records", description: "A complete copy of your Vault as a PDF" },
    { href: "/privacy", icon: "policy", label: "Privacy and data protection", description: "What we keep, who can see it and your rights" },
  ] },
] as const;

export default function SettingsOverviewPage() {
  const [profile, setProfile] = useState({ name: "Your profile", email: "", avatarUrl: "" });

  useEffect(() => {
    let active = true;
    void getSafeUserData(supabase).then(({ data }) => {
      if (!active || !data.user) return;
      const metadata = data.user.user_metadata as Record<string, unknown>;
      const name = [metadata.full_name, metadata.display_name, metadata.name].find((value): value is string => typeof value === "string" && value.trim().length > 0);
      setProfile({ name: name?.trim() || "Your profile", email: data.user.email ?? "", avatarUrl: "" });
      const user = data.user;
      void loadProfileIdentityChip(supabase, { userId: user.id, email: user.email ?? "" })
        .then((chip) => { if (active) setProfile((current) => ({ ...current, name: chip.displayName || current.name, avatarUrl: chip.avatarUrl })); })
        .catch(() => undefined);
    });
    return () => { active = false; };
  }, []);

  const initials = profile.name === "Your profile" ? "•" : profile.name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("");
  return <section className="lf-v52-settings-page" aria-labelledby="settings-title">
    <header className="lf-v52-settings-heading"><h1 id="settings-title">Settings</h1><p>Manage your profile, account and Vault preferences.</p></header>
    <Link href="/profile" className="lf-v52-settings-profile">
      <span className="lf-v52-settings-avatar" aria-hidden="true">{profile.avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={profile.avatarUrl} alt="" />
      ) : initials}</span>
      <span className="lf-v52-settings-profile-copy"><strong>{profile.name}</strong><small>{profile.email || "\u00a0"}</small><span>Edit profile</span></span>
      <Icon name="chevron_right" size={20} />
    </Link>
    {GROUPS.map((group) => <section key={group.title} className="lf-v52-settings-group" aria-labelledby={`settings-${group.title.toLowerCase()}`}>
      <h2 id={`settings-${group.title.toLowerCase()}`}>{group.title}</h2>
      <div className="lf-v52-settings-list">{group.items.map((item) => <Link key={item.href} href={item.href}>
        <span className="lf-v52-settings-icon"><Icon name={item.icon} size={20} /></span>
        <span className="lf-v52-settings-row-copy"><strong>{item.label}</strong><small>{item.description}</small></span>
        <Icon name="chevron_right" size={20} />
      </Link>)}</div>
    </section>)}
    <Link href="/support" className="lf-v52-settings-support"><Icon name="help" size={20} />Help<Icon name="chevron_right" size={20} /></Link>
  </section>;
}
