// The session is the GET /api/me query (spec §8): data is the signed-in user,
// null when signed out. A 401 here is not an "ended session" (quiet401).
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { api, isApiError } from "./api";
import { qk } from "./queryKeys";
import type { Me } from "./types";

export async function fetchMe(): Promise<Me | null> {
  try {
    return await api.get<Me>("/api/me", undefined, { quiet401: true });
  } catch (error) {
    if (isApiError(error) && error.status === 401) return null;
    throw error;
  }
}

export function useMe(): UseQueryResult<Me | null> {
  return useQuery({ queryKey: qk.me(), queryFn: fetchMe, staleTime: 5 * 60_000, retry: false });
}

/** The signed-in user inside guarded routes (RequireAuth has already loaded it). */
export function useSignedInMe(): Me {
  const { data } = useMe();
  if (!data) throw new Error("useSignedInMe used outside RequireAuth");
  return data;
}
