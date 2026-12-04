import { trpc } from "@/lib/trpc";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { httpBatchLink } from "@trpc/client";
import { createRoot } from "react-dom/client";
import superjson from "superjson";
import { WagmiProvider } from 'wagmi';
import App from "./App";
import "./index.css";
import { config } from "./lib/web3Config";

const runtimeGlobal = globalThis as typeof globalThis & {
  global?: typeof globalThis;
  process?: { env?: Record<string, string | undefined> };
};

runtimeGlobal.global = runtimeGlobal;
runtimeGlobal.process = runtimeGlobal.process ?? {};
runtimeGlobal.process.env = runtimeGlobal.process.env ?? {};

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,         // 30 seconds before data is considered stale
      refetchOnWindowFocus: true,
      retry: 1,                   // only retry once on failure
    },
  },
});

const trpcClient = trpc.createClient({
  links: [
    httpBatchLink({
      url: "/api/trpc",
      transformer: superjson,
      fetch(input, init) {
        return globalThis.fetch(input, {
          ...(init ?? {}),
          credentials: "include",
        });
      },
    }),
  ],
});

createRoot(document.getElementById("root")!).render(
  <WagmiProvider config={config}>
    <QueryClientProvider client={queryClient}>
      <trpc.Provider client={trpcClient} queryClient={queryClient}>
        <App />
      </trpc.Provider>
    </QueryClientProvider>
  </WagmiProvider>
);
