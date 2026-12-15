// Toasts (spec §7.0): bottom-left from 768 up, above the tab bar on phones; aria-live polite (sonner default).
import { Toaster } from "sonner";
import { DESKTOP_QUERY, useMediaQuery } from "../lib/useMediaQuery";

export function AppToaster() {
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const mobileBottom = "calc(80px + env(safe-area-inset-bottom, 0px))";
  return (
    <Toaster
      position={desktop ? "bottom-left" : "bottom-center"}
      offset={desktop ? 24 : { bottom: mobileBottom, left: 16, right: 16 }}
      mobileOffset={{ bottom: mobileBottom, left: 16, right: 16 }}
      containerAriaLabel="Notifications"
      toastOptions={{
        classNames: {
          toast: "!rounded-card !border !border-line !bg-surface !text-ink !font-sans !text-base",
          actionButton: "!bg-ember !text-ember-ink !font-semibold !rounded-ctl",
          description: "!text-ink-2",
        },
      }}
    />
  );
}
