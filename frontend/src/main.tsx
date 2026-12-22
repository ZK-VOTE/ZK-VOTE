import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "./lib/queryClient";
import "./index.css";
import "./lib/trustedTypes";
import App from "./App.tsx";
import { checkAndClearStaleCache } from "./lib/cache";
import {
  initErrorReporting,
  installGlobalErrorHooks,
  reporterConfigFromEnv,
} from "./lib/error-reporting/reporter";
import { RouteBreadcrumbs } from "./lib/error-reporting/RouteBreadcrumbs";

initErrorReporting(reporterConfigFromEnv(import.meta.env));
installGlobalErrorHooks();

// Clear stale caches on app startup if deployment version changed
checkAndClearStaleCache();

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <BrowserRouter>
      <RouteBreadcrumbs />
      <App />
    </BrowserRouter>
  </QueryClientProvider>,
);
