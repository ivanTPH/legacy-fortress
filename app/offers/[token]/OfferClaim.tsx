/** The offer page's buttons: a plain form for the code (works before scripts load) and counted provider links. */
export default function OfferClaim({ token, hasCode, providerName, links }: { token: string; hasCode: boolean; providerName: string; links: Array<{ label: string; href: string }> }) {
  return (
    <div className="lf-offer-actions">
      {hasCode ? (
        <form method="post" action="/api/offers/claim">
          <input type="hidden" name="token" value={token} />
          <button type="submit" className="lf-offer-primary">Get my offer code</button>
        </form>
      ) : null}
      {links.map((link) => <a key={link.href} className="lf-offer-secondary" href={link.href} rel="noopener noreferrer">{link.label || `Go to ${providerName}`}</a>)}
    </div>
  );
}
