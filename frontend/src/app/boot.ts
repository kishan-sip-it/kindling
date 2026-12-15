// One-time setup when the app starts.
import type { QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { setPasswordChangeHandler, setUnauthorizedHandler } from "../lib/api";
import { qk } from "../lib/queryKeys";
import { loginPath } from "./guards";

export const SESSION_ENDED = "Your session ended. Sign in again.";

/** v1 kept its token and user in localStorage under leadflow_*; v2 uses a cookie (spec §8). */
export function clearLegacyStorage(storage: Storage = window.localStorage): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key?.startsWith("leadflow_")) keys.push(key);
    }
    keys.forEach((key) => storage.removeItem(key));
  } catch {
    // Storage may be blocked (private mode); nothing to clear then.
  }
}

interface Navigator {
  navigate: (to: string, opts?: { replace?: boolean }) => unknown;
  state: { location: { pathname: string; search: string; hash: string } };
}

/** 401 anywhere: clear the cache, go to /login?next=<path>, toast (spec §7.0).
 *  403 password_change_required: go to /change-password (spec §6.2.5). */
export function installSessionHandlers(queryClient: QueryClient, router: Navigator): void {
  setUnauthorizedHandler(() => {
    const location = router.state.location;
    const signedOut = () => {
      queryClient.clear();
      queryClient.setQueryData(qk.me(), null);
    };
    signedOut();
    // Optimistic rollbacks run right after the failed request; clear again after them.
    window.setTimeout(signedOut, 0);
    if (location.pathname !== "/login") {
      toast(SESSION_ENDED, { id: "session-ended" });
      void router.navigate(loginPath(location), { replace: true });
    }
  });
  setPasswordChangeHandler(() => {
    void queryClient.invalidateQueries({ queryKey: qk.me() });
    if (router.state.location.pathname !== "/change-password") void router.navigate("/change-password", { replace: true });
  });
}
