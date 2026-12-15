import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { Toaster } from "sonner";
import { TooltipProvider } from "../ui/Tooltip";

export function makeClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  });
}

export function Providers({ client, children, path = "/" }: { client: QueryClient; children: ReactNode; path?: string }) {
  return (
    <QueryClientProvider client={client}>
      <TooltipProvider delayDuration={300}>
        <MemoryRouter initialEntries={[path]}>
          {children}
          <Toaster />
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export function renderWithProviders(ui: ReactElement, opts: { client?: QueryClient; path?: string } = {}) {
  const client = opts.client ?? makeClient();
  return { client, ...render(<Providers client={client} path={opts.path}>{ui}</Providers>) };
}
