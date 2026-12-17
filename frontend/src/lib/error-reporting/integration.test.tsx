import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "../../components/ErrorBoundary";
import { relayerFetch } from "../api";
import { clearBreadcrumbs, initErrorReporting } from "./reporter";

const sent: string[] = [];
initErrorReporting({
  endpoint: "https://otel.example.test",
  release: "abc123",
  environment: "test",
  sampleRate: 1,
  maxPerMinute: 10,
  transport: async (_url, body) => {
    sent.push(body);
  },
});

const flush = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => {
  sent.length = 0;
  clearBreadcrumbs();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("error reporting integration", () => {
  it("reports render errors caught by the boundary", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const Broken = (): never => {
      throw new Error("render exploded");
    };
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    );
    await flush();
    expect(sent.join()).toContain("render exploded");
    expect(sent.join()).toContain("react-boundary");
  });

  it("reports relayer 5xx responses with their request id", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ error: { requestId: "req-77" } }, { status: 500 }),
      ),
    );
    await expect(
      relayerFetch("/proposals/4", { maxRetries: 1, skipBackoff: true }),
    ).rejects.toThrow();
    await flush();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("req-77");
    expect(sent[0]).toContain("GET /proposals/:proposalSlug 500");
  });
});
