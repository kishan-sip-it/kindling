// Tags `/settings/tags`: everyone can add tags; admins rename, recolour and
// delete them (spec §5).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { api, isApiError } from "../../lib/api";
import { qk } from "../../lib/queryKeys";
import type { Tag, TagColor } from "../../lib/types";
import { useSignedInMe } from "../../lib/useMe";
import { Button } from "../../ui/Button";
import { Field } from "../../ui/Field";
import { IconButton } from "../../ui/IconButton";
import { Select } from "../../ui/Select";
import { Skeleton } from "../../ui/Skeleton";
import { TextInput } from "../../ui/TextInput";
import { TAG_DOT } from "../board/BoardCard";
import { SettingsPanel } from "./SettingsLayout";

const COLORS = Object.keys(TAG_DOT) as TagColor[];
const colorOptions = COLORS.map((c) => ({ value: c, label: c[0].toUpperCase() + c.slice(1) }));
const FALLBACK = "Couldn't save. Check your connection and try again.";

function useTagMutations() {
  const queryClient = useQueryClient();
  const done = () => {
    void queryClient.invalidateQueries({ queryKey: qk.tags() });
    void queryClient.invalidateQueries({ queryKey: qk.leads() });
  };
  const failed = (e: unknown) => toast(isApiError(e) ? e.message : FALLBACK);
  return {
    create: useMutation({ mutationFn: (body: { name: string; color: TagColor }) => api.post<Tag>("/api/tags", body), onSuccess: done, onError: failed }),
    update: useMutation({ mutationFn: ({ id, ...body }: { id: string; name?: string; color?: TagColor }) => api.patch<Tag>(`/api/tags/${id}`, body), onSuccess: done, onError: failed }),
    remove: useMutation({ mutationFn: (id: string) => api.del(`/api/tags/${id}`), onSuccess: done, onError: failed }),
  };
}

function TagRow({ tag, admin }: { tag: Tag; admin: boolean }) {
  const { update, remove } = useTagMutations();
  const [name, setName] = useState(tag.name);
  const dot = <span aria-hidden className="size-3 shrink-0 rounded-full" style={{ background: TAG_DOT[tag.color] }} />;
  return (
    <li className="flex min-h-[44px] flex-wrap items-center gap-3 border-b border-line px-3 py-1.5 last:border-b-0">
      {dot}
      {admin ? (
        <>
          <TextInput
            aria-label={`Name of tag ${tag.name}`}
            value={name}
            maxLength={40}
            className="min-w-0 flex-1"
            onChange={(e) => setName(e.target.value)}
            onBlur={() => name.trim() && name.trim() !== tag.name && update.mutate({ id: tag.id, name: name.trim() })}
          />
          <Select aria-label={`Colour of tag ${tag.name}`} value={tag.color} options={colorOptions} className="w-32" onChange={(e) => update.mutate({ id: tag.id, color: e.target.value as TagColor })} />
        </>
      ) : (
        <span className="flex-1 text-base text-ink">{tag.name}</span>
      )}
      <span className="num w-20 text-right text-sm text-ink-3">{tag.lead_count} leads</span>
      {admin && <IconButton label={`Delete tag ${tag.name}`} onClick={() => remove.mutate(tag.id)} icon={<Trash2 className="size-4" strokeWidth={1.75} />} />}
    </li>
  );
}

export function TagSettings() {
  const me = useSignedInMe();
  const admin = me.role === "admin";
  const { data: tags, isPending } = useQuery({ queryKey: qk.tags(), queryFn: () => api.get<Tag[]>("/api/tags") });
  const { create } = useTagMutations();
  const [name, setName] = useState("");
  const [color, setColor] = useState<TagColor>("stone");
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    create.mutate({ name: name.trim(), color }, { onSuccess: () => setName("") });
  }
  return (
    <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <SettingsPanel id="tags-list" title="Tags" description={admin ? "Rename, recolour or delete tags. Deleting a tag removes it from every lead." : "Tags your team uses on leads."}>
        {isPending ? (
          <Skeleton lines={4} />
        ) : !tags?.length ? (
          <p className="text-sm text-ink-3">No tags yet. Add one to group leads.</p>
        ) : (
          <ul className="rounded-card border border-line">
            {tags.map((t) => (
              <TagRow key={`${t.id}-${t.name}`} tag={t} admin={admin} />
            ))}
          </ul>
        )}
      </SettingsPanel>
      <SettingsPanel id="tags-add" title="Add a tag">
        <form onSubmit={submit} aria-label="Add a tag" className="flex flex-col gap-3">
          <Field label="Name">{(c) => <TextInput {...c} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />}</Field>
          <Field label="Colour">{(c) => <Select {...c} value={color} options={colorOptions} onChange={(e) => setColor(e.target.value as TagColor)} />}</Field>
          <Button type="submit" variant="primary" className="self-start" disabled={!name.trim() || create.isPending}>
            Add tag
          </Button>
        </form>
      </SettingsPanel>
    </div>
  );
}
