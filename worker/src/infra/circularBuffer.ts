/**
 * Represents a single tick from Deriv WebSocket.
 */
export interface Tick {
  price: number;
  digit: number;
  timestamp: number;
}

/**
 * Circular buffer for efficient fixed-size tick storage.
 * Avoids constant array reallocation from slice().
 */
export class CircularBuffer<T> {
  private buffer: (T | undefined)[];
  private head: number = 0;
  private _size: number = 0;
  private readonly capacity: number;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.buffer = new Array(capacity);
  }

  push(item: T): void {
    this.buffer[this.head] = item;
    this.head = (this.head + 1) % this.capacity;
    if (this._size < this.capacity) {
      this._size++;
    }
  }

  /**
   * Returns items in insertion order (oldest → newest).
   */
  toArray(): T[] {
    if (this._size === 0) return [];

    const result: T[] = [];
    const start = this._size < this.capacity ? 0 : this.head;

    for (let i = 0; i < this._size; i++) {
      const idx = (start + i) % this.capacity;
      result.push(this.buffer[idx] as T);
    }

    return result;
  }

  /**
   * Get the most recent item.
   */
  last(): T | undefined {
    if (this._size === 0) return undefined;
    const idx = (this.head - 1 + this.capacity) % this.capacity;
    return this.buffer[idx];
  }

  /**
   * Get the last N items (newest first → oldest).
   */
  lastN(n: number): T[] {
    const count = Math.min(n, this._size);
    const result: T[] = [];
    for (let i = 0; i < count; i++) {
      const idx = (this.head - 1 - i + this.capacity) % this.capacity;
      result.push(this.buffer[idx] as T);
    }
    return result.reverse(); // return oldest → newest
  }

  get size(): number {
    return this._size;
  }

  get full(): boolean {
    return this._size === this.capacity;
  }

  clear(): void {
    this.buffer = new Array(this.capacity);
    this.head = 0;
    this._size = 0;
  }
}
