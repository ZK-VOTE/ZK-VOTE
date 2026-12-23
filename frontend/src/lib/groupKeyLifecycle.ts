export interface GroupKeyEpoch {
  epoch: number;
  keyMaterial: string;
  wrappedForMembers: Record<string, string>;
  recoveryShares: Record<string, string>;
}

export interface GroupKeyState {
  currentEpoch: number;
  epochs: Record<number, GroupKeyEpoch>;
}

function deriveKey(seed: string, epoch: number): string {
  return `gk-epoch-${epoch}-${seed}`;
}

export function initGroupKeyState(
  memberIds: string[],
  seed = "init",
): GroupKeyState {
  const epoch = 1;
  const keyMaterial = deriveKey(seed, epoch);
  const wrappedForMembers: Record<string, string> = {};
  const recoveryShares: Record<string, string> = {};
  for (const id of memberIds) {
    wrappedForMembers[id] = `wrap(${id}:${keyMaterial})`;
    recoveryShares[id] = `share(${id}:${epoch}:${keyMaterial})`;
  }
  return {
    currentEpoch: epoch,
    epochs: {
      [epoch]: { epoch, keyMaterial, wrappedForMembers, recoveryShares },
    },
  };
}

export function rotateGroupKey(
  state: GroupKeyState,
  activeMemberIds: string[],
  seed = "rot",
): GroupKeyState {
  const nextEpoch = state.currentEpoch + 1;
  const keyMaterial = deriveKey(seed, nextEpoch);
  const wrappedForMembers: Record<string, string> = {};
  const recoveryShares: Record<string, string> = {};

  for (const id of activeMemberIds) {
    wrappedForMembers[id] = `wrap(${id}:${keyMaterial})`;
    recoveryShares[id] = `share(${id}:${nextEpoch}:${keyMaterial})`;
  }

  return {
    currentEpoch: nextEpoch,
    epochs: {
      ...state.epochs,
      [nextEpoch]: {
        epoch: nextEpoch,
        keyMaterial,
        wrappedForMembers,
        recoveryShares,
      },
    },
  };
}

export function encryptCommentForEpoch(
  state: GroupKeyState,
  plaintext: string,
): { epoch: number; ciphertext: string } {
  const epochData = state.epochs[state.currentEpoch];
  return {
    epoch: state.currentEpoch,
    ciphertext: `${epochData.keyMaterial}::${plaintext}`,
  };
}

export function decryptCommentAsMember(
  state: GroupKeyState,
  memberId: string,
  payload: { epoch: number; ciphertext: string },
): string {
  const epochData = state.epochs[payload.epoch];
  if (!epochData || !epochData.wrappedForMembers[memberId]) {
    throw new Error("Unauthorized: member lacks wrapped key for epoch");
  }
  const prefix = `${epochData.keyMaterial}::`;
  if (!payload.ciphertext.startsWith(prefix)) {
    throw new Error("Invalid ciphertext for epoch");
  }
  return payload.ciphertext.slice(prefix.length);
}
