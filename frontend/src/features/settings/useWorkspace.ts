// GET/PATCH /api/workspace for the admin settings pages.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "../../lib/api";
import { qk } from "../../lib/queryKeys";
import type { Me, Workspace, WorkspaceSettings } from "../../lib/types";

export function useWorkspace() {
  return useQuery({ queryKey: qk.workspace(), queryFn: () => api.get<Workspace>("/api/workspace") });
}

export function useSaveWorkspace(successMessage = "Settings saved") {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { name?: string; settings?: Partial<WorkspaceSettings> }) => api.patch<Workspace>("/api/workspace", body),
    onSuccess: (ws) => {
      queryClient.setQueryData(qk.workspace(), ws);
      const me = queryClient.getQueryData<Me>(qk.me());
      if (me) queryClient.setQueryData(qk.me(), { ...me, workspace: { ...me.workspace, name: ws.name, settings: ws.settings } });
      toast(successMessage);
    },
    onError: (error) => toast(isApiError(error) ? error.message : "Couldn't save. Check your connection and try again."),
  });
}
