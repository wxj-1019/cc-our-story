"use client";

import {
  QueryClient,
  QueryClientProvider,
  environmentManager,
} from "@tanstack/react-query";
import { createContext, use } from "react";
import { WeatherProvider } from "@/features/weather/weather-context";
import type { Bootstrap, HomeWeatherData } from "./api-types";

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
  weather = null,
  weatherUnavailable = false,
  children,
}: {
  bootstrap: Bootstrap;
  weather?: HomeWeatherData | null;
  weatherUnavailable?: boolean;
  children: React.ReactNode;
}) {
  const queryClient = getQueryClient();

  return (
    <BootstrapContext value={bootstrap}>
      <QueryClientProvider client={queryClient}>
        <WeatherProvider
          initialHome={weather ?? undefined}
          unavailable={weatherUnavailable}
        >
          {children}
        </WeatherProvider>
      </QueryClientProvider>
    </BootstrapContext>
  );
}

export function useBootstrap(): Bootstrap {
  const bootstrap = use(BootstrapContext);
  if (!bootstrap) throw new Error("BootstrapProvider is missing");
  return bootstrap;
}
