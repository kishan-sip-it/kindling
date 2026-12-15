// Optimistic mutations (spec §8): apply every cache patch in onMutate, put the
// snapshots back on error, toast with Undo (8 s, spec §7.0) when `undo` is given.
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useCallback, useRef } from "react";
import { toast } from "sonner";
import { isApiError } from "./api";

export interface CachePatch {
  key: QueryKey;
  /** Receives the cached value (undefined when not cached) and returns the new one. */
  update: (old: unknown) => unknown;
}

export interface UseOptimisticOptions<TVars, TData = unknown> {
  mutationFn: (vars: TVars) => Promise<TData>;
  patches: (vars: TVars) => CachePatch[];
  /** Vars that put things back; gets the server's answer too (bulk Undo needs `previous`). */
  undo?: (vars: TVars, data: TData) => TVars;
  /** Toast text on success; an empty string shows no toast. */
  successMessage?: (vars: TVars, data: TData) => string;
  onSuccess?: (data: TData, vars: TVars) => void;
}

interface Run<TVars> {
  vars: TVars;
  isUndo: boolean;
}

type Snapshot = Array<[QueryKey, unknown]>;

export const UNDO_MS = 8000;
const CONFLICT_MESSAGE = "Someone changed this lead. Showing the latest.";
const NETWORK_MESSAGE = "Couldn't save. Check your connection and try again.";

export function useOptimistic<TVars, TData = unknown>(options: UseOptimisticOptions<TVars, TData>) {
  const queryClient = useQueryClient();
  const optsRef = useRef(options);
  optsRef.current = options;
  const mutateRef = useRef<(run: Run<TVars>) => void>(() => {});

  const mutation = useMutation<TData, unknown, Run<TVars>, { snapshot: Snapshot; keys: QueryKey[] }>({
    mutationFn: ({ vars }) => optsRef.current.mutationFn(vars),
    onMutate: async ({ vars }) => {
      const patches = optsRef.current.patches(vars);
      const keys = patches.map((p) => p.key);
      await Promise.all(keys.map((queryKey) => queryClient.cancelQueries({ queryKey })));
      const snapshot: Snapshot = [];
      for (const patch of patches) {
        const matches = queryClient.getQueriesData({ queryKey: patch.key });
        // Patch every cached variant of a prefix key (all lead lists, …);
        // an exact key that is not cached yet is still written.
        const targets: Snapshot = matches.length ? matches : [[patch.key, undefined]];
        for (const [key, value] of targets) {
          snapshot.push([key, value]);
          queryClient.setQueryData(key, patch.update(value));
        }
      }
      return { snapshot, keys };
    },
    onError: (error, run, context) => {
      // Restore in reverse so a key patched twice ends at its first snapshot.
      // A key that was not cached before the patch is removed: TanStack ignores
      // setQueryData(key, undefined), and 401/409 skip the onSettled refetch.
      for (const [key, value] of [...(context?.snapshot ?? [])].reverse()) {
        if (value === undefined) queryClient.removeQueries({ queryKey: key, exact: true });
        else queryClient.setQueryData(key, value);
      }
      if (isApiError(error)) {
        // 401: api.ts already called the unauthorized handler (sign-in redirect + toast).
        if (error.status === 401 || error.code === "password_change_required") return;
        if (error.status === 409) {
          toast.error(CONFLICT_MESSAGE);
          context?.keys.forEach((queryKey) => queryClient.invalidateQueries({ queryKey }));
          return;
        }
        if (error.status >= 400 && error.status < 500) {
          toast.error(error.message);
          return;
        }
      }
      toast.error(NETWORK_MESSAGE, {
        action: { label: "Retry", onClick: () => mutateRef.current(run) },
      });
    },
    onSuccess: (data, run) => {
      const { undo, successMessage, onSuccess } = optsRef.current;
      onSuccess?.(data, run.vars);
      if (run.isUndo || !successMessage) return;
      const message = successMessage(run.vars, data);
      if (!message) return;
      if (undo) {
        toast(message, {
          duration: UNDO_MS,
          action: { label: "Undo", onClick: () => mutateRef.current({ vars: undo(run.vars, data), isUndo: true }) },
        });
      } else {
        toast(message);
      }
    },
    onSettled: (_data, error, _run, context) => {
      if (isApiError(error) && (error.status === 401 || error.status === 409)) return;
      context?.keys.forEach((queryKey) => queryClient.invalidateQueries({ queryKey }));
    },
  });

  mutateRef.current = mutation.mutate;
  const { mutate: rawMutate, mutateAsync: rawMutateAsync } = mutation;
  const mutate = useCallback((vars: TVars) => rawMutate({ vars, isUndo: false }), [rawMutate]);
  const mutateAsync = useCallback((vars: TVars) => rawMutateAsync({ vars, isUndo: false }), [rawMutateAsync]);

  return {
    mutate,
    mutateAsync,
    isPending: mutation.isPending,
    isError: mutation.isError,
    isSuccess: mutation.isSuccess,
    error: mutation.error,
    reset: mutation.reset,
  };
}
