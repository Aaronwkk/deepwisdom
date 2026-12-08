import type { VersionRef } from "./contracts";

export class Registry<T extends VersionRef> {
  private readonly entries = new Map<string, T>();

  register(entry: T): void {
    const key = this.key(entry);
    if (this.entries.has(key)) {
      throw new Error(`Duplicate registration: ${key}`);
    }
    this.entries.set(key, entry);
  }

  resolve(ref: VersionRef): T {
    const entry = this.entries.get(this.key(ref));
    if (!entry) throw new Error(`Missing registration: ${this.key(ref)}`);
    return entry;
  }

  private key(ref: VersionRef): string {
    return `${ref.id}@${ref.version}`;
  }
}
