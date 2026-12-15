// The signed-in app frame (spec §7.0). Below 768: top bar, bottom tab bar and
// floating "+". 768–1279: 64 px icon rail. ≥1280: 232 px rail (248 px ≥1600).
// No max-width container: content runs from the rail to the right edge with
// 16 / 24 / 32 px gutters.
import { useEffect, useState } from "react";
import { Outlet } from "react-router-dom";
import { toast } from "sonner";
import { useMe } from "../../lib/useMe";
import { useShortcuts } from "../../lib/useShortcuts";
import { CommandPalette } from "./CommandPalette";
import { ProgressLine } from "./ProgressLine";
import { Rail } from "./Rail";
import { SandboxBanner } from "./SandboxBanner";
import { ShortcutSheet } from "./ShortcutSheet";
import { TabBar } from "./TabBar";
import { TopBar } from "./TopBar";
import { SHORTCUTS_EVENT, useShellActions } from "./useShellActions";

export const OFFLINE_MESSAGE = "You're offline. Changes will fail until you reconnect.";
const OFFLINE_TOAST_ID = "offline";

function useOfflineToast() {
  useEffect(() => {
    const offline = () => toast(OFFLINE_MESSAGE, { id: OFFLINE_TOAST_ID, duration: Infinity });
    const online = () => toast.dismiss(OFFLINE_TOAST_ID);
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    if (typeof navigator !== "undefined" && navigator.onLine === false) offline();
    return () => {
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
    };
  }, []);
}

/** Applies the theme preference to <html data-theme> (light | dark | system). */
export function useTheme(theme: string | undefined) {
  useEffect(() => {
    const value = theme === "dark" || theme === "system" ? theme : "light";
    document.documentElement.dataset.theme = value;
  }, [theme]);
}

export function AppShell() {
  const { data: me } = useMe();
  const actions = useShellActions();
  const [sheetOpen, setSheetOpen] = useState(false);
  useOfflineToast();
  useTheme(me?.prefs?.theme);

  useEffect(() => {
    const open = () => setSheetOpen(true);
    window.addEventListener(SHORTCUTS_EVENT, open);
    return () => window.removeEventListener(SHORTCUTS_EVENT, open);
  }, []);

  // ⌘K / Ctrl-K lives in CommandPalette; it is not a single-key shortcut, so it stays on (WCAG 2.1.4).
  useShortcuts(
    {
      "/": actions.search,
      c: actions.newLead,
      t: actions.newTask,
      "?": () => setSheetOpen(true),
      "g t": () => actions.navigate("/today"),
      "g l": () => actions.navigate("/leads"),
      "g b": () => actions.navigate("/board"),
      "g k": () => actions.navigate("/tasks"),
      "g r": () => actions.navigate("/reports"),
    },
    { enabled: me?.prefs?.shortcuts !== false && !sheetOpen },
  );

  if (!me) return null;

  return (
    <div className="min-h-dvh bg-bg md:flex">
      <a
        href="#main"
        className="sr-only z-[60] rounded-ctl bg-ember px-3 py-2 font-semibold text-ember-ink focus:not-sr-only focus:fixed focus:left-2 focus:top-2"
      >
        Skip to content
      </a>
      <Rail className="hidden md:flex" />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar className="md:hidden" />
        <ProgressLine className="top-14 md:top-0" />
        <SandboxBanner />
        <main
          id="main"
          tabIndex={-1}
          className="flex min-w-0 flex-1 flex-col px-4 pb-[calc(96px+var(--safe-bottom))] pt-4 focus:outline-none md:px-6 md:pb-6 md:pt-6 2xl:px-8"
        >
          <Outlet />
        </main>
      </div>
      <TabBar className="md:hidden" />
      <ShortcutSheet open={sheetOpen} onOpenChange={setSheetOpen} />
      <CommandPalette />
    </div>
  );
}
