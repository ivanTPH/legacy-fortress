"use client";

import { useState } from "react";
import { WILL_INTENTS, type WillIntent } from "../../lib/legal/willHistory";

type Option = { id: string; label: string };

/**
 * Adding a Will when one already exists (owner, 24 Dec 2026): replace it, add an extra one, or record a change
 * (a codicil). If there is more than one current Will, the person says which one is replaced or changed.
 */
export default function WillIntentChooser({ current, onChoose, onCancel }: {
  current: Option[];
  onChoose: (intent: WillIntent, willId: string | null) => void;
  onCancel: () => void;
}) {
  const [intent, setIntent] = useState<WillIntent | null>(null);
  const [willId, setWillId] = useState<string>(current[0]?.id ?? "");
  const needsPick = (intent === "replace" || intent === "change") && current.length > 1;

  function next() {
    if (!intent) return;
    if (intent === "extra") return onChoose("extra", null);
    if (needsPick && !willId) return;
    onChoose(intent, needsPick ? willId : current[0]?.id ?? null);
  }

  return (
    <section className="lf-will-intent" aria-labelledby="lf-will-intent-title">
      <h2 id="lf-will-intent-title">You already have a Will saved</h2>
      <p>What would you like to add?</p>
      <div className="lf-will-intent-options" role="radiogroup" aria-labelledby="lf-will-intent-title">
        {WILL_INTENTS.map((option) => (
          <label key={option.value} className={`lf-will-intent-option${intent === option.value ? " is-selected" : ""}`}>
            <input type="radio" name="lf-will-intent" value={option.value} checked={intent === option.value} onChange={() => setIntent(option.value)} />
            <span><strong>{option.title}</strong><small>{option.help}</small></span>
          </label>
        ))}
      </div>
      {needsPick ? (
        <label className="lf-will-intent-pick">{intent === "replace" ? "Which Will does it replace?" : "Which Will does it change?"}
          <select value={willId} onChange={(event) => setWillId(event.target.value)}>
            {current.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
        </label>
      ) : null}
      <div className="lf-will-intent-actions">
        <button type="button" className="lf-primary-btn" onClick={next} disabled={!intent}>Continue</button>
        <button type="button" className="lf-secondary-btn" onClick={onCancel}>Cancel</button>
      </div>
    </section>
  );
}
