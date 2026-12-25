"use client";

import {
  QueryClient,
  QueryClientProvider,
  environmentManager,
} from "@tanstack/react-query";
import { createContext, use } from "react";
import type { Bootstrap } from "./api-types";

const BootstrapContext = createContext<Bootstrap | null>(null);

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: 60_000, retry: 1 },
    },
  });
}

let browserQueryClient: QueryClient | undefined;

function getQueryClient() {
  if (environmentManager.isServer()) return makeQueryClient();
  browserQueryClient ??= makeQueryClient();
  return browserQueryClient;
}

export function Providers({
  bootstrap,
  children,
}: {
  bootstrap: Bootstrap;
  children: React.ReactNode;
}) {
  const queryClient = getQueryClient();

  return (
    <BootstrapContext value={bootstrap}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </BootstrapContext>
  );
}

export function useBootstrap(): Bootstrap {
  const bootstrap = use(BootstrapContext);
  if (!bootstrap) throw new Error("BootstrapProvider is missing");
  return bootstrap;
}
