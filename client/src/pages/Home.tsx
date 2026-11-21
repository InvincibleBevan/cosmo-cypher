import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Bot,
  Check,
  ChevronRight,
  CircleHelp,
  Code2,
  Download,
  Gamepad2,
  Heart,
  LockKeyhole,
  MessageCircle,
  QrCode,
  Radio,
  ShieldCheck,
  Sparkles,
  UsersRound,
  X,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";

type Mode = "code" | "qr";
type PairStatus = "starting" | "waiting" | "complete" | "failed" | "cancelled" | "expired";
type PairState = {
  status: PairStatus;
  mode: Mode;
  expiresAt: number;
  qr?: string;
  pairingCode?: string;
  message?: string;
};

function OrbitalMark({ small = false }: { small?: boolean }) {
  return (
    <svg className={small ? "orbital-mark orbital-mark-small" : "orbital-mark"} viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="15.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M7 29.5c4.4-9.9 11-15.8 20.5-17.4 6.8-1.1 12.1.5 15.8 4.8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M18 31.5a10 10 0 1 1 13.8-14.4" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
      <circle cx="39.2" cy="15.8" r="3.3" fill="currentColor" />
      <circle cx="11" cy="31" r="2" fill="currentColor" />
    </svg>
  );
}

function PairingPanel() {
  const [mode, setMode] = useState<Mode>("code");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [consent, setConsent] = useState(false);
  const [pair, setPair] = useState<PairState | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => activeRequest.current?.abort();
  }, []);

  async function startPairing(event: FormEvent) {
    event.preventDefault();
    setError("");
    setPair(null);
    if (!consent) {
      setError("Confirm the account-safety notice before continuing.");
      return;
    }
    const controller = new AbortController();
    activeRequest.current = controller;
    setBusy(true);
    setPair({ status: "starting", mode, expiresAt: Date.now() + 5 * 60 * 1000 });
    try {
      const response = await fetch("/api/pairings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        signal: controller.signal,
        body: JSON.stringify({
          mode: mode === "code" ? "code" : "qr",
          phoneNumber: mode === "code" ? phoneNumber.replace(/\D/g, "") : undefined,
          consent,
        }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(data.error || "Could not start a pairing session.");
      }
      if (!response.body || !response.headers.get("content-type")?.includes("text/event-stream")) {
        throw new Error("The pairing stream could not be opened. Start again.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let terminal = false;
      while (!terminal) {
        const { value, done } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        let boundary = buffer.indexOf("\n\n");
        while (boundary !== -1) {
          const frame = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const dataLine = frame.split(/\r?\n/).find(line => line.startsWith("data:"));
          if (dataLine) {
            const state = JSON.parse(dataLine.slice(5).trim()) as PairState;
            setPair(state);
            terminal = ["complete", "failed", "cancelled", "expired"].includes(state.status);
          }
          if (terminal) break;
          boundary = buffer.indexOf("\n\n");
        }
        if (done) break;
      }
      if (!terminal && !controller.signal.aborted) throw new Error("The pairing stream ended before the session finished.");
      await reader.cancel().catch(() => undefined);
    } catch (reason) {
      if (!controller.signal.aborted) {
        setPair(null);
        setError(reason instanceof Error ? reason.message : "Could not start a pairing session.");
      }
    } finally {
      if (activeRequest.current === controller) activeRequest.current = null;
      setBusy(false);
    }
  }

  function cancelPairing() {
    activeRequest.current?.abort();
    activeRequest.current = null;
    setBusy(false);
    setPair(previous => previous ? { ...previous, status: "cancelled", message: "Pairing was cancelled. No session ID is available on this page." } : null);
  }

  function reset() {
    activeRequest.current?.abort();
    activeRequest.current = null;
    setPair(null);
    setError("");
    setBusy(false);
  }

  const isActive = pair?.status === "starting" || pair?.status === "waiting";
  const needsPhone = mode === "code";

  return (
    <section className="pair-card" id="connect" aria-labelledby="connect-title">
      <div className="pair-card-topline">
        <span className="eyebrow"><span className="live-dot" /> PRIVATE LINK SESSION</span>
        <span className="step-mark">01 <span>/</span> 03</span>
      </div>
      <div className="pair-card-heading">
        <div>
          <p className="section-kicker">YOUR DEVICE, YOUR CONTROL</p>
          <h2 id="connect-title">Connect WhatsApp</h2>
          <p className="pair-intro">Link your own account. Your session ID is sent privately to that account's own chat.</p>
          <p className="pair-risk">Baileys is an unofficial WhatsApp Web integration, is not affiliated with WhatsApp, and may carry a risk of account restrictions.</p>
        </div>
        <div className="pair-shield"><ShieldCheck size={21} strokeWidth={1.7} /></div>
      </div>

      {!isActive && pair?.status !== "complete" && (
        <form onSubmit={startPairing} className="pair-form">
          <div className="mode-switch" role="tablist" aria-label="Choose connection method">
            <button type="button" role="tab" aria-selected={mode === "code"} className={mode === "code" ? "mode-tab selected" : "mode-tab"} onClick={() => setMode("code")}>
              <PhoneGlyph /> <span>Phone code</span>
            </button>
            <button type="button" role="tab" aria-selected={mode === "qr"} className={mode === "qr" ? "mode-tab selected" : "mode-tab"} onClick={() => setMode("qr")}>
              <QrCode size={16} /> <span>QR code</span>
            </button>
          </div>

          {needsPhone ? (
            <label className="field-label" htmlFor="phone-number">
              WhatsApp number <span>country code included</span>
              <div className="phone-field">
                <span className="phone-prefix">+</span>
                <input
                  id="phone-number"
                  value={phoneNumber}
                  onChange={event => setPhoneNumber(event.target.value.replace(/[^\d+\s()-]/g, ""))}
                  placeholder="1 555 010 2468"
                  inputMode="tel"
                  autoComplete="tel"
                  maxLength={22}
                  required
                />
              </div>
              <small>Use digits and your country code. The plus sign is optional.</small>
            </label>
          ) : (
            <div className="qr-prep"><QrCode size={20} /><span>We’ll show a one-time QR code here. Scan it from WhatsApp’s <b>Linked devices</b> screen.</span></div>
          )}

          <label className="consent-row">
            <input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} />
            <span>I own or am authorized to link this WhatsApp account. I understand the session ID is account access and must stay private.</span>
          </label>
          {error && <p className="form-error" role="alert"><CircleHelp size={15} /> {error}</p>}
          <button className="connect-button" type="submit" disabled={busy || !consent || (needsPhone && phoneNumber.replace(/\D/g, "").length < 7)}>
            {busy ? <><span className="spinner" /> Starting secure session…</> : <>Start private pairing <ArrowRight size={17} /></>}
          </button>
          <p className="micro-note"><LockKeyhole size={12} /> No session ID is returned to this page.</p>
        </form>
      )}

      {isActive && (
        <div className="pair-progress" aria-live="polite">
          <div className="progress-state"><span className="live-dot" /> <span>{pair?.status === "starting" ? "Preparing connection" : pair.mode === "code" ? "Waiting for code entry" : "Waiting for QR scan"}</span></div>
          {pair?.status === "starting" && <div className="loading-orbit"><OrbitalMark /></div>}
          {pair?.status === "waiting" && pair.mode === "code" && pair.pairingCode && (
            <div className="pair-code-box">
              <span className="section-kicker">ONE-TIME WHATSAPP CODE</span>
              <strong>{pair.pairingCode}</strong>
              <p>In WhatsApp: Settings → Linked devices → Link a device → Link with phone number.</p>
            </div>
          )}
          {pair?.status === "waiting" && pair.mode === "qr" && pair.qr && (
            <div className="qr-box">
              <QRCodeSVG value={pair.qr} size={208} level="M" bgColor="#ffffff" fgColor="#07151b" includeMargin />
              <p>Open WhatsApp → Settings → Linked devices → Link a device, then scan this one-time QR.</p>
            </div>
          )}
          {pair?.status === "waiting" && !pair.pairingCode && !pair.qr && <p className="pair-help">Waiting for WhatsApp to issue the one-time link…</p>}
          <div className="progress-foot"><span>Expires in a few minutes</span><button type="button" className="text-button danger" onClick={() => void cancelPairing()}><X size={14} /> Cancel</button></div>
        </div>
      )}

      {pair?.status === "complete" && (
        <div className="complete-state" aria-live="polite">
          <div className="complete-icon"><Check size={22} /></div>
          <p className="section-kicker">DEVICE LINKED</p>
          <h3>Check your WhatsApp chat.</h3>
          <p>{pair.message || "Your session ID was sent to the linked account's own chat. It was not shown on this page."}</p>
          <div className="secret-reminder"><LockKeyhole size={16} /><span>Move the value into a secret environment variable. Don’t paste it into public repos, screenshots, or support chats.</span></div>
          <button type="button" className="text-button" onClick={reset}>Close this session <ArrowRight size={15} /></button>
        </div>
      )}

      {pair && ["failed", "cancelled", "expired"].includes(pair.status) && (
        <div className="failed-state" role="status">
          <div className="failed-icon"><X size={18} /></div>
          <div><b>{pair.status === "expired" ? "Pairing expired" : pair.status === "cancelled" ? "Pairing cancelled" : "Pairing didn’t finish"}</b><p>{pair.message || "No session ID is available on this page. Start again if you still want to link your account."}</p></div>
          <button type="button" className="text-button" onClick={reset}>Try again <ArrowRight size={15} /></button>
        </div>
      )}
    </section>
  );
}

function PhoneGlyph() {
  return <span className="phone-glyph" aria-hidden="true">#</span>;
}

const features = [
  { icon: MessageCircle, tag: "MESSAGES", title: "Status tools", body: "Opt-in status save, read, reply, and reaction workflows, including heart reactions." },
  { icon: UsersRound, tag: "GROUPS", title: "Group controls", body: "Owner/admin-gated moderation commands with group tools disabled by default." },
  { icon: Bot, tag: "ASSIST", title: "Chat + AI", body: "Simple chat commands plus an optional AI provider you configure with your own key." },
  { icon: Download, tag: "MEDIA", title: "Media downloads", body: "Direct media links with HTTPS and an explicit host allowlist to reduce abuse." },
  { icon: Heart, tag: "PRIVACY", title: "Anti-delete + reactions", body: "Short-lived text cache and automatic reactions—both off until the owner enables them." },
  { icon: Gamepad2, tag: "PLAY", title: "RPG + fun", body: "Virtual stars, daily and work commands, coin toss, 8-ball, and lightweight jokes." },
];

function Home() {
  return (
    <main className="site-shell">
      <div className="ambient ambient-one" aria-hidden="true" />
      <div className="ambient ambient-two" aria-hidden="true" />
      <header className="site-header page-wrap">
        <a className="brand" href="#top" aria-label="COSMO-CYPHER home">
          <OrbitalMark small />
          <span>COSMO<span className="brand-hyphen">-</span>CYPHER</span>
        </a>
        <nav className="main-nav" aria-label="Main navigation">
          <a href="#features">Features</a>
          <a href="#how-it-works">How it works</a>
          <a href="#credits">Credits</a>
        </nav>
        <a className="header-cta" href="#connect">Connect your WhatsApp <ArrowUpRight size={15} /></a>
      </header>

      <section className="hero page-wrap" id="top">
        <div className="hero-copy">
          <div className="hero-kicker"><span className="kicker-line" /> SELF-HOSTED WHATSAPP TOOLKIT <span className="kicker-index">/ 001</span></div>
          <h1>Make your<br /><span>WhatsApp</span><br />work for you.</h1>
          <p className="hero-lede">A modular Baileys bot with useful automation, a transparent setup, and your account kept in your hands.</p>
          <div className="hero-actions">
            <a className="primary-link" href="#connect">Link your account <ArrowRight size={17} /></a>
            <a className="secondary-link" href="#features">Explore the toolkit <ArrowDownRight size={16} /></a>
          </div>
          <div className="hero-caption"><span className="caption-dot" /> Built for accounts you own or are authorized to manage.</div>
        </div>

        <div className="hero-orbit" aria-hidden="true">
          <div className="orbit-ring ring-a" /><div className="orbit-ring ring-b" /><div className="orbit-ring ring-c" />
          <div className="orbit-core"><OrbitalMark /><span>CC / 01</span></div>
          <div className="orbit-satellite satellite-a" /><div className="orbit-satellite satellite-b" />
          <div className="orbit-label label-top">AUTH · LOCAL</div>
          <div className="orbit-label label-bottom">LINK STATUS <b>READY</b></div>
          <span className="orbit-coordinate">0.000 / 01.000</span>
        </div>

        <div className="hero-side-note">
          <span className="side-index">A / 01</span>
          <p>Connect with a one-time code or QR. Your session ID is delivered only to your linked WhatsApp chat.</p>
          <a href="#connect" aria-label="Jump to WhatsApp connection"><ChevronRight size={17} /></a>
        </div>
      </section>

      <div className="trust-strip page-wrap">
        <div><span className="trust-led" /><span>Baileys-powered</span></div>
        <div><LockKeyhole size={15} /><span>Session stays private</span></div>
        <div><Code2 size={15} /><span>Self-host the bot runtime</span></div>
        <div className="strip-right">COSMO-CYPHER <span>·</span> BEVANSOCEITY</div>
      </div>

      <div className="connect-wrap page-wrap">
        <div className="connect-aside">
          <span className="section-kicker">CONNECTION / 01</span>
          <h2>Pair with<br />intention.</h2>
          <p>WhatsApp asks you to approve the new linked device. COSMO-CYPHER never asks for your WhatsApp password.</p>
          <div className="aside-callout"><ShieldCheck size={17} /><span>Review every device from WhatsApp → Settings → Linked devices.</span></div>
        </div>
        <PairingPanel />
      </div>

      <section className="feature-section page-wrap" id="features">
        <div className="section-heading">
          <div><p className="section-kicker">CAPABILITY MAP / 02</p><h2>One bot. Your rules.</h2></div>
          <p>Features are modular. Anything that reads, reacts to, or stores messages stays off until the owner opts in.</p>
        </div>
        <div className="feature-grid">
          {features.map((feature, index) => {
            const Icon = feature.icon;
            return <article className="feature-card" key={feature.title}>
              <div className="feature-top"><span>0{index + 1}</span><Icon size={18} strokeWidth={1.6} /></div>
              <p className="feature-tag">{feature.tag}</p>
              <h3>{feature.title}</h3>
              <p className="feature-body">{feature.body}</p>
              <span className="feature-line" />
            </article>;
          })}
        </div>
        <div className="feature-footnote"><Sparkles size={15} /><span>Includes menu, status save/send, group moderation, chatbot, media tools, anti-delete, AI, RPG/economy, fun commands, status replies/reactions/autoreactions, and call rejection.</span></div>
      </section>

      <section className="steps-section page-wrap" id="how-it-works">
        <div className="steps-heading"><p className="section-kicker">FLOW / 03</p><h2>From link to live.</h2><p>The portal issues a private session credential. Your bot runs separately on persistent hosting you control.</p></div>
        <div className="steps-list">
          <div className="step-item"><span className="step-number">01</span><div><b>Choose a link method</b><p>Use an eight-digit phone code or scan a one-time QR from WhatsApp’s Linked devices screen.</p></div><QrCode size={18} /></div>
          <div className="step-item"><span className="step-number">02</span><div><b>Find your session ID</b><p>After linking, check the same WhatsApp account’s own chat. The page will never show the credential.</p></div><MessageCircle size={18} /></div>
          <div className="step-item"><span className="step-number">03</span><div><b>Run your own bot</b><p>Set SESSION_ID as a secret environment variable and keep persistent storage attached to your host.</p></div><Radio size={18} /></div>
        </div>
      </section>

      <section className="security-banner page-wrap">
        <div className="security-icon"><LockKeyhole size={20} /></div>
        <div><p className="section-kicker">SESSION ID = ACCOUNT ACCESS</p><h2>Keep it out of public view.</h2><p>Anyone who gets the session ID may control the linked session. Never share it in screenshots, repositories, or public support channels. Unlink a device immediately if you think it was exposed.</p></div>
        <a href="#connect">Start pairing <ArrowUpRight size={16} /></a>
      </section>

      <footer className="site-footer page-wrap" id="credits">
        <div className="footer-brand"><a className="brand" href="#top"><OrbitalMark small /><span>COSMO<span className="brand-hyphen">-</span>CYPHER</span></a><p>Build your own orbit.</p></div>
        <div className="footer-credit"><span className="section-kicker">CREATOR & MAINTAINER</span><b>Bevansoceity</b><span>All project credits to Bevansoceity.</span></div>
        <div className="footer-disclosure"><span className="section-kicker">THIRD-PARTY ACKNOWLEDGEMENTS</span><p>Built with Baileys by WhiskeySockets. Feature categories inspired by MALVIN-XD by MalvinTechInfo. COSMO-CYPHER is independently implemented and is not affiliated with WhatsApp.</p></div>
        <div className="footer-bottom"><span>Unofficial WhatsApp Web integration · Use responsibly</span><a href="https://github.com/MalvinTechInfo/MALVIN-XD" target="_blank" rel="noreferrer">Feature inspiration <ArrowUpRight size={13} /></a><span>© 2026 COSMO-CYPHER</span></div>
      </footer>
    </main>
  );
}

export default Home;
