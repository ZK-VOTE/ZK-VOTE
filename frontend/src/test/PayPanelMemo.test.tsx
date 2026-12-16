import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import PayPanel from "../components/PayPanel";
import { relayerFetch } from "../lib/api";

vi.mock("../lib/api", () => ({
  relayerFetch: vi.fn(async () => Response.json({ hash: "abc" })),
  generateIdempotencyKey: () => "key-1",
}));
vi.mock("../hooks/useWalletSession", () => ({
  useSessionBoundForm: () => ({ blockReason: () => null }),
}));

describe("PayPanel memo privacy (#1094)", () => {
  it("warns that memos are public and permanent", () => {
    render(<PayPanel />);
    expect(screen.getByRole("note")).toHaveTextContent(/public and permanent/i);
  });

  it("sends only the hash when hash mode is on", async () => {
    vi.stubGlobal("alert", vi.fn());
    render(<PayPanel />);
    fireEvent.change(screen.getByLabelText("Destination address"), {
      target: { value: "GDEST" },
    });
    fireEvent.change(screen.getByLabelText("Memo (optional)"), {
      target: { value: "abc" },
    });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: /^Send/ }));

    await waitFor(() =>
      expect(relayerFetch).toHaveBeenCalledWith("/pay", expect.anything()),
    );
    const body = JSON.parse(
      vi.mocked(relayerFetch).mock.calls[0]![1]!.body as string,
    );
    expect(body.memoHash).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(body.memo).toBeUndefined();
    vi.unstubAllGlobals();
  });
});
