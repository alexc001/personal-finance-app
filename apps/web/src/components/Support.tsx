import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import QRCode from 'qrcode';
import { DISCORD_URL, PUBLISHER, WALLETS, type Wallet } from '../lib/support';
import { Dialog } from './Dialog';

/** Sidebar buttons: the Discord community and the donate window. */
export function SupportButtons() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="support-row">
        <a className="btn support-btn discord" href={DISCORD_URL} target="_blank" rel="noopener noreferrer" title="Join the community on Discord">
          <ChatIcon /> Discord
        </a>
        <button className="support-btn donate" onClick={() => setOpen(true)} title="Support the project with a crypto donation">
          💜 Donate
        </button>
      </div>
      {open && <DonateDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function ChatIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1.1-4.6A8 8 0 1 1 21 12z" /><path d="M9 11h.01M12 11h.01M15 11h.01" />
    </svg>
  );
}

export function DonateDialog({ onClose }: { onClose: () => void }) {
  const [pick, setPick] = useState(0);
  const w = WALLETS[pick]!;
  return (
    <Dialog open wide title="Support Personal Finance" onClose={onClose} footer={<button onClick={onClose}>Close</button>}>
      <p style={{ marginTop: 0 }}>
        This app is free, with no ads and no tracking, made by <b>{PUBLISHER}</b>. If it helps you, a donation keeps it going. 💜
        Prefer to help another way? Ideas and bug reports in the <a href={DISCORD_URL} target="_blank" rel="noopener noreferrer">Discord</a> help just as much.
      </p>
      <div className="coin-tabs" role="tablist" aria-label="Coin">
        {WALLETS.map((x, i) => (
          <button key={x.coin} role="tab" aria-selected={i === pick} className={i === pick ? 'on' : ''} onClick={() => setPick(i)} style={{ ['--coin' as string]: x.color }}>
            <span className="coin-dot" />{x.coin} <span className="muted small">{x.ticker}</span>
          </button>
        ))}
      </div>
      <WalletCard key={w.coin} w={w} />
      <ul className="donate-notes small muted">
        <li><b>Send only {w.ticker} on {w.network}</b> to this address, and check the first and last few characters after you paste. Crypto sent on the wrong network or to a wrong address is usually lost for good.</li>
        <li>Donations are voluntary gifts: you get nothing in return, they can't be refunded, and they aren't tax-deductible. See <Link to="/legal?doc=terms" onClick={onClose}>Terms, section 6</Link>.</li>
      </ul>
    </Dialog>
  );
}

function WalletCard({ w }: { w: Wallet }) {
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    // The QR holds the plain address (no payment-URI prefix), which every wallet app can scan.
    QRCode.toDataURL(w.address, { margin: 1, width: 360, errorCorrectionLevel: 'M', color: { dark: '#0d1418', light: '#ffffff' } })
      .then(setQr).catch(() => setQr(null));
  }, [w.address]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(w.address); } catch {
      const t = document.createElement('textarea'); t.value = w.address; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  return (
    <div className="wallet-card" style={{ ['--coin' as string]: w.color }}>
      <div className="wallet-qr">{qr ? <img src={qr} alt={`QR code for the ${w.coin} address`} /> : <div className="wallet-qr-empty" />}</div>
      <div className="wallet-info">
        <div className="wallet-coin"><span className="coin-dot" />{w.coin} <span className="tag">{w.network}</span></div>
        <div className="wallet-addr" aria-label={`${w.coin} address`}>
          <b>{w.address.slice(0, 6)}</b>{w.address.slice(6, -6)}<b>{w.address.slice(-6)}</b>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="primary" onClick={copy}>{copied ? '✓ Copied' : 'Copy address'}</button>
        </div>
        <div className="small muted">{w.note}</div>
      </div>
    </div>
  );
}
