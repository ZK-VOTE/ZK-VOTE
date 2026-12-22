import {
  decryptCommentAsMember,
  encryptCommentForEpoch,
  initGroupKeyState,
  rotateGroupKey,
} from "../groupKeyLifecycle";

describe("Group key lifecycle for encrypted comments", () => {
  it("rotates keys on membership removal, blocks removed member on new comments, and preserves old access", () => {
    const initial = initGroupKeyState(["alice", "bob"]);
    const preRotationComment = encryptCommentForEpoch(initial, "hello team");

    const rotated = rotateGroupKey(initial, ["alice"]);
    expect(rotated.currentEpoch).toBe(2);
    expect(rotated.epochs[2].recoveryShares["bob"]).toBeUndefined();
    expect(rotated.epochs[2].recoveryShares["alice"]).toBeDefined();

    const postRotationComment = encryptCommentForEpoch(rotated, "secret update");

    expect(decryptCommentAsMember(rotated, "alice", preRotationComment)).toBe(
      "hello team",
    );
    expect(decryptCommentAsMember(rotated, "alice", postRotationComment)).toBe(
      "secret update",
    );
    expect(() =>
      decryptCommentAsMember(rotated, "bob", postRotationComment),
    ).toThrow(/Unauthorized/);
  });
});
