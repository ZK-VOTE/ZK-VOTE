import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  findMissingRoutes,
  registeredPaths,
  type RouteVariant,
} from "../src/routes/registry.js";
import { buildOpenApiDocument } from "../src/openapi.js";

const VARIANTS: readonly RouteVariant[] = ["unversioned", "v1", "v2"];

function specPaths(): string[] {
  return Object.keys(buildOpenApiDocument().paths ?? {});
}

describe("route/OpenAPI parity", () => {
  it("the registry mounts the same route paths at every variant", () => {
    const unversioned = registeredPaths("unversioned");
    for (const variant of ["v1", "v2"] as const) {
      // Nova is intentionally unversioned only.
      const expected = unversioned.filter((path) => path !== "/api/v1/nova");
      assert.deepEqual(registeredPaths(variant), expected);
    }
  });

  it("every registered route appears in the spec for each prefix", () => {
    assert.deepEqual(findMissingRoutes(VARIANTS, specPaths()), []);
  });

  it("the spec is version-agnostic; prefixes come only from the registry", () => {
    const versioned = specPaths().filter(
      (path) => path.startsWith("/api/v1/") || path.startsWith("/api/v2/"),
    );
    // The Nova proof aggregator is the sole intentionally version-pinned path.
    assert.deepEqual(versioned, ["/api/v1/nova/aggregate"]);
  });

  it("fails when a registered route is missing from the spec", () => {
    const withoutVote = specPaths().filter((path) => path !== "/vote");
    const missing = findMissingRoutes(["unversioned"], withoutVote);
    assert.deepEqual(missing, [{ variant: "unversioned", path: "/vote" }]);
  });
});
