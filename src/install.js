// Helpers for the "put Pumpdown on your Home Screen" prompt. No imports, so any file can use it.
export function installEnv() {
  if (typeof navigator === "undefined") return { ios: false, android: false, inApp: false, standalone: false, mobile: false };
  const ua = navigator.userAgent || "";
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const android = /Android/i.test(ua);
  // Instagram, Facebook, TikTok and similar open links in their own mini browser, which can't install anything
  const inApp = /Instagram|FBAN|FBAV|FB_IAB|TikTok|musical_ly|BytedanceWebview|Snapchat|Twitter|LinkedInApp|\bLine\//i.test(ua);
  let standalone = false;
  try { standalone = !!(window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true; } catch (e) {}
  return { ios, android, inApp, standalone, mobile: ios || android };
}
export function installAvailable() { const e = installEnv(); return e.mobile && !e.standalone; }
export function openInstallHelp() { try { window.dispatchEvent(new Event("pd-install-open")); } catch (e) {} }
