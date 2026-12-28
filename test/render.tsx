// Shared React Testing Library helpers for *.component.test.tsx tests.
// Always creates a fresh QueryClient with retries disabled so component tests
// stay fast and isolated.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type RenderOptions, type RenderResult, render } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import type { ReactElement, ReactNode } from "react";

export function createTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });
}

export function renderWithQuery(
  ui: ReactElement,
  options?: {
    queryClient?: QueryClient;
    userOptions?: Parameters<typeof userEvent.setup>[0];
    renderOptions?: Omit<RenderOptions, "wrapper">;
  },
): RenderResult & { queryClient: QueryClient; user: UserEvent } {
  const queryClient = options?.queryClient ?? createTestQueryClient();
  const user = userEvent.setup(options?.userOptions);
  const result = render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
    options?.renderOptions,
  );
  return {
    ...result,
    rerender(nextUi: ReactNode) {
      result.rerender(<QueryClientProvider client={queryClient}>{nextUi}</QueryClientProvider>);
    },
    queryClient,
    user,
  };
}
