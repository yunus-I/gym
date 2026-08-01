'use client';

import { useState, useEffect } from 'react';
import { Monitor, Download, Check } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export default function InstallPwaButton() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);

  useEffect(() => {
    // Check if running in standalone window mode (installed)
    if (typeof window !== 'undefined') {
      const isStandaloneMode =
        window.matchMedia('(display-mode: standalone)').matches ||
        (window.navigator as any).standalone === true;

      setIsStandalone(isStandaloneMode);

      const handleBeforeInstallPrompt = (e: Event) => {
        e.preventDefault();
        setDeferredPrompt(e as BeforeInstallPromptEvent);
      };

      const handleAppInstalled = () => {
        setIsInstalled(true);
        setDeferredPrompt(null);
        console.log('[PWA] GymOS Pro was successfully installed!');
      };

      window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.addEventListener('appinstalled', handleAppInstalled);

      return () => {
        window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
        window.removeEventListener('appinstalled', handleAppInstalled);
      };
    }
  }, []);

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;

    try {
      await deferredPrompt.prompt();
      const choiceResult = await deferredPrompt.userChoice;

      if (choiceResult.outcome === 'accepted') {
        console.log('[PWA] User accepted desktop installation');
        setIsInstalled(true);
      } else {
        console.log('[PWA] User dismissed installation prompt');
      }
      setDeferredPrompt(null);
    } catch (err) {
      console.error('[PWA] Installation error:', err);
    }
  };

  if (isStandalone || isInstalled || !deferredPrompt) {
    return null; // Don't show if already installed or prompt unavailable
  }

  return (
    <button
      onClick={handleInstallClick}
      className="hidden sm:flex items-center gap-2 bg-gradient-to-r from-[#FF6B00] to-[#FF8C39] hover:from-[#E05E00] hover:to-[#FF6B00] text-black font-black text-[11px] uppercase tracking-wider px-3.5 py-1.5 rounded-xl shadow-lg shadow-[#FF6B00]/20 transition-all hover:scale-105 active:scale-95 border-none cursor-pointer"
      title="Install GymOS Pro as a Desktop Application"
    >
      <Monitor className="w-3.5 h-3.5 text-black" />
      <span>Install App</span>
    </button>
  );
}
