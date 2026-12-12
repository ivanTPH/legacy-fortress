"use client";

import { useState } from "react";
import Icon from "../../../../components/ui/Icon";
import { supabase } from "../../../../lib/supabaseClient";
import { SettingsCard, SettingsPageShell, StatusNote } from "../../components/settings/SettingsPrimitives";

/**
 * Download a copy of my records (owner request, 12 Dec 2026): a complete PDF of the owner's own Vault, made on the
 * server from their own rows only. Open while a vault is locked or paused, so a copy is always available.
 */
export default function MyRecordsPage() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const download = async () => {
    setBusy(true); setMessage("");
    try {
      const token = (await supabase.auth.getSession()).data.session?.access_token;
      if (!token) { setMessage("Sign in again to download your records."); return; }
      const response = await fetch("/api/privacy/my-records", { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) {
        const json = await response.json().catch(() => ({})) as { message?: string };
        setMessage(json.message ?? "Your records couldn't be prepared. Please try again in a moment.");
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = (response.headers.get("Content-Disposition") ?? "").match(/filename="([^"]+)"/)?.[1] ?? "legacy-fortress-my-records.pdf";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setMessage("Your PDF has downloaded. Keep it somewhere safe: it includes account and policy numbers.");
    } catch {
      setMessage("Your records couldn't be prepared. Please try again in a moment.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <SettingsPageShell title="Download my records" subtitle="A complete copy of everything in your own Vault, as a PDF.">
      <SettingsCard title="What's included" description="Everything you've recorded in your own Vault, not vaults shared with you.">
        <ul className="lf-my-records-list">
          <li><Icon name="folder_open" size={20} />Every record in every area, with all the details you entered, including account and policy numbers</li>
          <li><Icon name="favorite" size={20} />Your wishes, pets and possessions</li>
          <li><Icon name="group" size={20} />Your people, who can see your Vault, and who receives it after your death</li>
          <li><Icon name="description" size={20} />The names of attached documents and photos (open each record to download the files themselves)</li>
        </ul>
        <div><button type="button" className="lf-primary-btn" disabled={busy} onClick={() => void download()}><Icon name="download" size={20} />{busy ? "Preparing your PDF…" : "Download PDF"}</button></div>
        {message ? <StatusNote message={message} /> : null}
      </SettingsCard>
    </SettingsPageShell>
  );
}
