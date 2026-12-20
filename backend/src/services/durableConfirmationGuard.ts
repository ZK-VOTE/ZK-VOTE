export interface ConfirmationEvent {
  ledger: number;
  txHash: string;
  status: 'pending' | 'confirmed' | 'failed';
}

export class DurableConfirmationGuard {
  private lastLedger = 0;
  private readonly events = new Map<string, ConfirmationEvent>();

  record(event: ConfirmationEvent): void {
    if (this.lastLedger > 0 && event.ledger > this.lastLedger + 1) {
      throw new Error(`Ledger gap detected: expected ${this.lastLedger + 1}, got ${event.ledger}`);
    }
    this.lastLedger = Math.max(this.lastLedger, event.ledger);
    this.events.set(event.txHash, event);
  }

  replaySince(ledger: number): ConfirmationEvent[] {
    return Array.from(this.events.values())
      .filter((e) => e.ledger >= ledger)
      .sort((a, b) => a.ledger - b.ledger || a.txHash.localeCompare(b.txHash));
  }
}
