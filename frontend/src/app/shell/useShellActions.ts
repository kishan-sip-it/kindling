// Actions shared by the rail, top bar, tab bar and keyboard shortcuts.
import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "../../lib/api";
import { qk } from "../../lib/queryKeys";

export const SEARCH_EVENT = "kindling:search";
export const PALETTE_EVENT = "kindling:palette";
export const SHORTCUTS_EVENT = "kindling:shortcuts";

export function useShellActions() {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  const newLead = useCallback(() => navigate("/leads/new"), [navigate]);
  const newTask = useCallback(() => navigate("/tasks?new=1"), [navigate]);
  const importCsv = useCallback(() => navigate("/leads/import"), [navigate]);

  const search = useCallback(() => {
    if (location.pathname === "/leads") window.dispatchEvent(new CustomEvent(SEARCH_EVENT));
    else navigate("/leads", { state: { focusSearch: true } });
  }, [location.pathname, navigate]);

  const openPalette = useCallback(() => window.dispatchEvent(new CustomEvent(PALETTE_EVENT)), []);
  const openShortcuts = useCallback(() => window.dispatchEvent(new CustomEvent(SHORTCUTS_EVENT)), []);

  const signOut = useCallback(async () => {
    try {
      await api.post("/api/auth/logout");
    } catch {
      // Signing out locally still makes sense if the request fails.
    }
    queryClient.clear();
    queryClient.setQueryData(qk.me(), null);
    navigate("/login", { replace: true });
    toast("You're signed out.");
  }, [navigate, queryClient]);

  return { newLead, newTask, importCsv, search, openPalette, openShortcuts, signOut, navigate };
}
