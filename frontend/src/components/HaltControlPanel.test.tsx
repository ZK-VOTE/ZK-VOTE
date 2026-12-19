import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import HaltControlPanel from "./HaltControlPanel";

const relayerFetchMock = vi.fn();
vi.mock("../lib/api", () => ({
  relayerFetch: (...args: unknown[]) => relayerFetchMock(...args),
}));

const state = {
  guardian: "GGUARD",
  signers: ["GSIGNER"],
  threshold: 1,
  halt: null,
  ratifyApprovals: [],
  resumeApprovals: [],
};
const respond = (body: unknown) => ({ ok: true, json: async () => body });

afterEach(() => vi.clearAllMocks());

describe("HaltControlPanel (#1100)", () => {
  it("renders nothing for someone who is not a guardian or signer", async () => {
    relayerFetchMock.mockResolvedValue(respond(state));
    const { container } = render(<HaltControlPanel publicKey="GOTHER" kit={{} as never} />);
    await waitFor(() => expect(relayerFetchMock).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("confirms the tiers, signs in the wallet and shows the result", async () => {
    relayerFetchMock.mockImplementation(async (path: string) => {
      if (path.endsWith("/state")) return respond(state);
      if (path.endsWith("/build")) return respond({ xdr: "UNSIGNED", networkPassphrase: "net" });
      return respond({ txHash: "abc123", state });
    });
    const signTransaction = vi.fn().mockResolvedValue({ signedTxXdr: "SIGNED" });
    render(<HaltControlPanel publicKey="GGUARD" kit={{ signTransaction } as never} />);

    fireEvent.click(await screen.findByLabelText("Vote Submission"));
    fireEvent.change(screen.getByLabelText("Halt reason"), { target: { value: "incident" } });
    fireEvent.click(screen.getByText("Activate halt"));
    expect(screen.getByText("This affects: Vote Submission.")).toBeInTheDocument();
    expect(signTransaction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Confirm"));

    await screen.findByText(/abc123/);
    expect(signTransaction).toHaveBeenCalledWith("UNSIGNED", {
      networkPassphrase: "net",
      address: "GGUARD",
    });
  });
});
