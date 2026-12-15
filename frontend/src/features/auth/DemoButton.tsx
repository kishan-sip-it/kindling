// "Try the live demo" (spec §6.3): POST /api/demo creates a sandbox and signs
// the visitor in as its admin, then the app opens on Today.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { api, isApiError } from "../../lib/api";
import { qk } from "../../lib/queryKeys";
import type { AuthResult } from "../../lib/types";
import { Button } from "../../ui/Button";
import { cn } from "../../ui/cn";
import { COPY, commonErrorCopy } from "./copy";

function demoErrorCopy(error: unknown): string {
  if (isApiError(error) && (error.code === "demo_busy" || error.status === 503)) return COPY.demoBusy;
  return commonErrorCopy(error);
}

export function DemoButton({
  variant = "primary",
  fullWidth = false,
  className,
}: {
  variant?: "primary" | "outline";
  /** Full width always; otherwise full width only on phones. */
  fullWidth?: boolean;
  className?: string;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const start = useMutation({
    mutationFn: () => api.post<AuthResult>("/api/demo"),
    onSuccess: (result) => {
      // A new person in a new workspace: nothing cached may carry over.
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
      queryClient.setQueryData(qk.me(), result.user);
      navigate("/today", { replace: true });
    },
  });

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <Button
        variant={variant === "primary" ? "primary" : "secondary"}
        loading={start.isPending}
        onClick={() => start.mutate()}
        className={fullWidth ? "w-full" : "w-full sm:w-auto"}
      >
        {start.isPending ? "Starting the demo…" : "Try the live demo"}
      </Button>
      {start.isError && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {demoErrorCopy(start.error)}
        </p>
      )}
    </div>
  );
}
