import { isRouteErrorResponse, useRouteError } from "react-router-dom";
import { isApiError } from "../../lib/api";
import { Button } from "../../ui/Button";
import { NotFound } from "./NotFound";

/** Route error boundary (spec §7.12): "Something broke on this screen." + Reload + request id. */
export function ErrorPage({ standalone = false }: { standalone?: boolean }) {
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFound standalone={standalone} />;
  const requestId = isApiError(error) ? error.requestId : null;
  if (import.meta.env.DEV) console.error(error);

  const body = (
    <section role="alert" aria-labelledby="err-title" className="flex flex-col items-start gap-4">
      <h1 id="err-title" className="font-display text-xl text-ink">
        Something broke on this screen.
      </h1>
      <p className="max-w-[70ch] text-base text-ink-2">Reload to try again. If it keeps happening, tell your admin.</p>
      <Button variant="primary" onClick={() => window.location.reload()}>
        Reload
      </Button>
      {requestId && (
        <p className="text-sm text-ink-3">
          Request id: <code className="num select-all text-ink-2">{requestId}</code>
        </p>
      )}
    </section>
  );
  if (!standalone) return body;
  return <main className="min-h-dvh bg-bg px-4 py-6 md:px-6 2xl:px-8">{body}</main>;
}
