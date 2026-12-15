// Capture form `/settings/form` (admin): the hosted form link, the embed
// snippet with Copy, rotating the key, and a live preview in a third column
// at ≥1600 (spec §7.10).
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { api, isApiError } from "../../lib/api";
import { qk } from "../../lib/queryKeys";
import type { Workspace } from "../../lib/types";
import { useMediaQuery } from "../../lib/useMediaQuery";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { Skeleton } from "../../ui/Skeleton";
import { WEEK_QUERY } from "../tasks/TasksPage";
import { CopyButton } from "../team/OneTimePassword";
import { SettingsPanel } from "./SettingsLayout";
import { useWorkspace } from "./useWorkspace";

export function formUrl(key: string): string {
  return `${window.location.origin}/f/${key}`;
}

export function embedSnippet(key: string): string {
  return `<iframe src="${formUrl(key)}" title="Contact us" style="width:100%;min-height:640px;border:0" loading="lazy"></iframe>`;
}

export function FormSettings() {
  const { data: ws } = useWorkspace();
  const wide = useMediaQuery(WEEK_QUERY);
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const rotate = useMutation({
    mutationFn: () => api.post<{ public_form_key: string }>("/api/workspace/form-key/rotate"),
    onSuccess: (data) => {
      queryClient.setQueryData<Workspace>(qk.workspace(), (old) => (old ? { ...old, public_form_key: data.public_form_key } : old));
      setConfirming(false);
      toast("New form link ready. The old link no longer works.");
    },
    onError: (error) => toast(isApiError(error) ? error.message : "Couldn't save. Check your connection and try again."),
  });
  if (!ws) return <Skeleton lines={6} />;
  const key = ws.public_form_key ?? "";
  const url = formUrl(key);
  const snippet = embedSnippet(key);

  return (
    <div className="grid min-w-0 items-start gap-4 xl:grid-cols-2 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)]">
      <SettingsPanel id="form-link" title="Form link" description="Share it anywhere. Every submission becomes a new lead, and admins get a notification.">
        <div className="flex flex-wrap items-center gap-2">
          <a href={url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 break-all text-base text-ember underline">
            {url}
          </a>
          <CopyButton text={url} label="Copy link" />
        </div>
        <Button variant="secondary" className="self-start" onClick={() => setConfirming(true)}>
          Rotate link
        </Button>
      </SettingsPanel>
      <SettingsPanel id="form-embed" title="Embed on your website" description="Paste this where the form should appear.">
        <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-ctl bg-sunken p-3 font-mono text-sm text-ink">{snippet}</pre>
        <div className="self-start">
          <CopyButton text={snippet} label="Copy snippet" />
        </div>
      </SettingsPanel>
      {wide && (
        <SettingsPanel id="form-preview" title="Live preview" third className="xl:col-span-2 2xl:col-span-1 2xl:row-span-2">
          <iframe src={`/f/${key}`} title="Capture form preview" className="h-[640px] w-full rounded-ctl border border-line bg-bg" />
        </SettingsPanel>
      )}
      <Dialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Rotate the form link?"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => rotate.mutate()} disabled={rotate.isPending}>
              Rotate link
            </Button>
          </>
        }
      >
        <p className="text-base text-ink">The current link and every embed using it stop working. Update your website with the new snippet.</p>
      </Dialog>
    </div>
  );
}
