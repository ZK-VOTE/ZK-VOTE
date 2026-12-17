import { describe, expect, it } from "vitest";
import {
  addBreadcrumb,
  clearBreadcrumbs,
  createErrorReporter,
  daoIdOf,
  reporterConfigFromEnv,
  routeTemplate,
} from "./reporter";
import { scrubString, scrubValue } from "./scrub";

const ADDRESS = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const BASE = {
  endpoint: "https://otel.example.test",
  release: "abc123",
  environment: "test",
};

function collect() {
  const sent: { url: string; body: string }[] = [];
  return {
    sent,
    transport: async (url: string, body: string) => {
      sent.push({ url, body });
    },
  };
}

describe("scrubber", () => {
  it("reduces Stellar addresses to a suffix", () => {
    expect(scrubString(`paid ${ADDRESS} now`)).toBe(
      `paid G…${ADDRESS.slice(-4)} now`,
    );
    expect(scrubString(ADDRESS)).not.toContain(ADDRESS);
  });

  it("replaces long encoded blobs such as proof bytes", () => {
    const proof = "QUJDREVGRw".repeat(12);
    expect(scrubString(`proof=${proof}`)).toBe("proof=[blob]");
  });

  it("redacts values under vote, proof and secret keys", () => {
    const out = scrubValue({
      nullifier: "123",
      voteChoice: "yes",
      proofBytes: "x",
      secretKey: "S...",
      route: "/dao/:id",
    }) as Record<string, string>;
    expect(out.nullifier).toBe("[redacted]");
    expect(out.voteChoice).toBe("[redacted]");
    expect(out.proofBytes).toBe("[redacted]");
    expect(out.secretKey).toBe("[redacted]");
    expect(out.route).toBe("/dao/:id");
  });
});

describe("reporter", () => {
  it("is a no-op without an endpoint", () => {
    const { sent, transport } = collect();
    createErrorReporter({
      ...BASE,
      endpoint: undefined,
      sampleRate: 1,
      maxPerMinute: 10,
      transport,
    }).captureException(new Error("boom"), { mechanism: "manual" });
    expect(sent).toHaveLength(0);
  });

  it("sends an OTLP log record with release metadata and the request id", async () => {
    const { sent, transport } = collect();
    const reporter = createErrorReporter({
      ...BASE,
      sampleRate: 1,
      maxPerMinute: 10,
      transport,
    });
    const err = Object.assign(new Error("render failed"), {
      requestId: "req-42",
    });
    reporter.captureException(err, {
      mechanism: "react-boundary",
      componentStack: "at Pay",
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe("https://otel.example.test/v1/logs");
    const body = JSON.parse(sent[0]!.body);
    const attrs = body.resourceLogs[0].scopeLogs[0].logRecords[0]
      .attributes as { key: string; value: { stringValue: string } }[];
    const get = (k: string) =>
      attrs.find((a) => a.key === k)?.value.stringValue;
    expect(get("service.version")).toBe("abc123");
    expect(get("deployment.environment")).toBe("test");
    expect(get("request.id")).toBe("req-42");
    expect(get("error.mechanism")).toBe("react-boundary");
  });

  it("never sends wallet addresses or proof material", async () => {
    const { sent, transport } = collect();
    const reporter = createErrorReporter({
      ...BASE,
      sampleRate: 1,
      maxPerMinute: 10,
      transport,
    });
    reporter.captureException(
      new Error(`failed for ${ADDRESS} proof=${"QUJDREVGRw".repeat(12)}`),
      { mechanism: "manual" },
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(sent[0]!.body).not.toContain(ADDRESS);
    expect(sent[0]!.body).not.toContain("QUJDREVGRw".repeat(3));
  });

  it("honours the sample rate", async () => {
    const { sent, transport } = collect();
    const reporter = createErrorReporter({
      ...BASE,
      sampleRate: 0.5,
      maxPerMinute: 100,
      transport,
      random: () => 0.7,
    });
    reporter.captureException(new Error("dropped"), { mechanism: "manual" });
    await Promise.resolve();
    expect(sent).toHaveLength(0);
  });

  it("drops events beyond the per-minute limit and resets next minute", async () => {
    const { sent, transport } = collect();
    let t = 0;
    const reporter = createErrorReporter({
      ...BASE,
      sampleRate: 1,
      maxPerMinute: 2,
      transport,
      now: () => t,
      random: () => 0,
    });
    for (let i = 0; i < 3; i++)
      reporter.captureException(new Error(`e${i}`), { mechanism: "manual" });
    t = 60_000;
    reporter.captureException(new Error("next minute"), {
      mechanism: "manual",
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(sent).toHaveLength(3);
  });

  it("does not throw when the transport fails", async () => {
    const reporter = createErrorReporter({
      ...BASE,
      sampleRate: 1,
      maxPerMinute: 10,
      transport: () => Promise.reject(new Error("network down")),
    });
    expect(() =>
      reporter.captureException(new Error("x"), { mechanism: "manual" }),
    ).not.toThrow();
    await new Promise((r) => setTimeout(r, 0));
  });
});

describe("config and routes", () => {
  it("clamps the sample rate and falls back on invalid values", () => {
    expect(
      reporterConfigFromEnv({ VITE_ERROR_SAMPLE_RATE: "7" }).sampleRate,
    ).toBe(1);
    expect(
      reporterConfigFromEnv({ VITE_ERROR_SAMPLE_RATE: "-1" }).sampleRate,
    ).toBe(0);
    expect(
      reporterConfigFromEnv({ VITE_ERROR_SAMPLE_RATE: "nope" }).sampleRate,
    ).toBe(1);
    expect(
      reporterConfigFromEnv({ VITE_ERROR_MAX_PER_MINUTE: "0" }).maxPerMinute,
    ).toBe(30);
  });

  it("generalises numeric route segments", () => {
    expect(routeTemplate("/dao/12/proposal/7")).toBe("/dao/:id/proposal/:id");
    expect(routeTemplate("/pay")).toBe("/pay");
    expect(routeTemplate("/daos/3-secret-club/proposals/9-fire-bob?x=1")).toBe(
      "/daos/:daoSlug/proposals/:proposalSlug",
    );
    expect(daoIdOf("/daos/3-secret-club/members")).toBe("3");
    expect(daoIdOf("/pay")).toBeUndefined();
  });

  it("redacts hex and decimal field values and vote assignments", () => {
    const out = scrubString(
      `n=${"ab".repeat(32)} m=${"7".repeat(40)} voteChoice: yes`,
    );
    expect(out).toBe("n=[blob] m=[number] voteChoice: [redacted]");
  });

  it("attaches the last 20 breadcrumbs, scrubbed", async () => {
    clearBreadcrumbs();
    for (let i = 0; i < 25; i++) addBreadcrumb("api", `step-${i} ${ADDRESS}`);
    const { sent, transport } = collect();
    createErrorReporter({
      ...BASE,
      sampleRate: 1,
      maxPerMinute: 10,
      transport,
    }).captureException(new Error("x"), { mechanism: "manual" });
    await new Promise((r) => setTimeout(r, 0));
    const body = sent[0]!.body;
    expect(body).not.toContain("step-4 ");
    expect(body).toContain("step-5 ");
    expect(body).toContain("step-24 ");
    expect(body).not.toContain(ADDRESS);
    clearBreadcrumbs();
  });
});
