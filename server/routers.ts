import { router } from "./_core/trpc";

// No server-side procedures are needed. The DApp reads and writes directly to
// the Sepolia network via wagmi/viem. The old localhost-only faucet (which could
// not work on Sepolia) has been removed.
export const appRouter = router({});

export type AppRouter = typeof appRouter;
