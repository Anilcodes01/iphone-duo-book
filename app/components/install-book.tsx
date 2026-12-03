"use client";

import { useEffect, useState } from "react";

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export default function InstallBook() {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [ios, setIos] = useState(false);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)");
    const installed = () => { setPrompt(null); setIos(false); setHelp(false); };
    const offer = (event: Event) => { event.preventDefault(); if (!standalone.matches) setPrompt(event as InstallPrompt); };
    const frame = requestAnimationFrame(() => {
      if (!standalone.matches && !(navigator as Navigator & { standalone?: boolean }).standalone) {
        setIos(/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
      }
    });
    window.addEventListener("beforeinstallprompt", offer);
    window.addEventListener("appinstalled", installed);
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator && window.isSecureContext) {
      void navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => { /* Reading remains available if offline storage is unavailable. */ });
    }
    return () => { cancelAnimationFrame(frame); window.removeEventListener("beforeinstallprompt", offer); window.removeEventListener("appinstalled", installed); };
  }, []);

  if (!prompt && !ios) return null;
  return <div className="install-control">
    <button className="icon-button" aria-label="Install book" title="Install book" aria-expanded={ios ? help : undefined} onClick={async () => {
      if (prompt) { await prompt.prompt(); await prompt.userChoice; setPrompt(null); }
      else setHelp(!help);
    }}><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5"/></svg></button>
    {help && <div className="install-help" role="status">Tap Share, then Add to Home Screen. Enable Open as Web App if shown.</div>}
  </div>;
}
