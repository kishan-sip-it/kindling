// Route guards (spec §8): the session is the useMe() query.
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useMe } from "../lib/useMe";
import { Button } from "../ui/Button";
import { Skeleton } from "../ui/Skeleton";
import { AdminsOnly } from "./pages/AdminsOnly";

/** `next` for /login: only a same-site path ("/…", never "//…"), else /today (no open redirect). */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/today";
  return next;
}

export function loginPath(location: { pathname: string; search: string; hash?: string }): string {
  const here = `${location.pathname}${location.search}${location.hash ?? ""}`;
  return here === "/" || here.startsWith("/login") ? "/login" : `/login?next=${encodeURIComponent(here)}`;
}

function SessionLoading() {
  return (
    <div className="flex min-h-dvh flex-col gap-4 bg-bg p-6" aria-busy="true">
      <Skeleton className="h-8 w-48" />
      <Skeleton lines={6} />
    </div>
  );
}

function SessionError({ retry }: { retry: () => void }) {
  return (
    <main className="flex min-h-dvh flex-col items-start gap-4 bg-bg px-4 py-6 md:px-6 2xl:px-8">
      <h1 className="font-display text-xl">Couldn't reach Kindling.</h1>
      <p className="text-base text-ink-2">Check your connection and try again.</p>
      <Button variant="primary" onClick={retry}>
        Try again
      </Button>
    </main>
  );
}

/** Signed-in users only; others go to /login?next=<this path>. */
export function RequireAuth() {
  const { data: me, isPending, isError, refetch } = useMe();
  const location = useLocation();
  if (isPending) return <SessionLoading />;
  if (isError) return <SessionError retry={() => void refetch()} />;
  if (!me) return <Navigate to={loginPath(location)} replace />;
  return <Outlet />;
}

/** A one-time password must be replaced first (spec §6.2.5). */
export function RequirePasswordChanged() {
  const { data: me } = useMe();
  if (me?.must_change_password) return <Navigate to="/change-password" replace />;
  return <Outlet />;
}

/** Admin-only screens render "Admins only" for members; no admin UI reaches the DOM. */
export function RequireAdmin() {
  const { data: me } = useMe();
  if (me?.role !== "admin") return <AdminsOnly />;
  return <Outlet />;
}
