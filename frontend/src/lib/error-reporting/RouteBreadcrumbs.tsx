import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { addBreadcrumb, routeTemplate } from "./reporter";

/** Records each navigation as a privacy-safe breadcrumb (#1091). Renders nothing. */
export function RouteBreadcrumbs() {
  const { pathname } = useLocation();
  useEffect(() => {
    addBreadcrumb("navigation", routeTemplate(pathname));
  }, [pathname]);
  return null;
}
