import { THEME_STORAGE_KEY } from "@/lib/theme";

const boot = `(function(){try{var k=${JSON.stringify(THEME_STORAGE_KEY)};var s=localStorage.getItem(k);var t=s==="dark"||s==="light"?s:"light";document.documentElement.dataset.theme=t;document.documentElement.style.colorScheme=t;}catch(e){document.documentElement.dataset.theme="light";}})();`;

// Run before first paint even when the Next.js runtime is still downloading.
export function ThemeScript({ nonce }: { nonce?: string }) {
  return <script id="theme-boot" nonce={nonce} dangerouslySetInnerHTML={{ __html: boot }} />;
}
