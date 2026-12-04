import { lazy, Suspense } from "react";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { RouteErrorBoundary } from "./components/RouteErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";

const Home = lazy(() => import("./pages/Home"));
const Holder = lazy(() => import("./pages/Holder"));
const Issuer = lazy(() => import("./pages/Issuer"));
const RiskManager = lazy(() => import("./pages/RiskManager"));
const Regulator = lazy(() => import("./pages/Regulator"));
const Admin = lazy(() => import("./pages/Admin"));
const Governance = lazy(() => import("./pages/Governance"));

const LiquidityMining = lazy(() => import("./pages/LiquidityMining"));
const DIDProfile = lazy(() => import("./pages/DIDProfile"));
const Swap = lazy(() => import("./pages/Swap"));
const PoolManager = lazy(() => import("./pages/PoolManager"));

function safePage(LazyComponent: React.LazyExoticComponent<React.ComponentType<any>>) {
  return function SafePage() {
    return (
      <RouteErrorBoundary>
        <LazyComponent />
      </RouteErrorBoundary>
    );
  };
}

function PageLoader() {
  return (
    <div className="flex items-center justify-center min-h-screen bg-background">
      <div className="flex flex-col items-center gap-4">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
        <p className="text-sm text-muted-foreground">Loading...</p>
      </div>
    </div>
  );
}

function Router() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Switch>
        <Route path={"/"} component={safePage(Home)} />
        <Route path={"/holder"} component={safePage(Holder)} />
        <Route path={"/issuer"} component={safePage(Issuer)} />
        <Route path={"/risk-manager"} component={safePage(RiskManager)} />
        <Route path={"/regulator"} component={safePage(Regulator)} />
        <Route path={"/admin"} component={safePage(Admin)} />
        <Route path={"/governance"} component={safePage(Governance)} />

        <Route path={"/liquidity-mining"} component={safePage(LiquidityMining)} />
        <Route path={"/swap"} component={safePage(Swap)} />
        <Route path={"/pool-manager"} component={safePage(PoolManager)} />
        <Route path={"/did"} component={safePage(DIDProfile)} />
        <Route path={"/404"} component={NotFound} />
        <Route component={NotFound} />
      </Switch>
    </Suspense>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider
        defaultTheme="light"
        // switchable
      >
        <TooltipProvider>
          <Toaster />
          <Router />
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
