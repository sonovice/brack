export class History<T> {
  private past: T[] = [];
  private future: T[] = [];
  private value: T;

  constructor(initial: T, private readonly limit = 100) { this.value = initial; }
  get current(): T { return this.value; }
  get canUndo(): boolean { return this.past.length > 0; }
  get canRedo(): boolean { return this.future.length > 0; }

  commit(change: (current: T) => T): T {
    const next = change(this.value);
    if (next === this.value) return this.value;
    this.past.push(this.value);
    if (this.past.length > this.limit) this.past.shift();
    this.value = next;
    this.future = [];
    return next;
  }

  replace(next: T): T { this.past = []; this.future = []; this.value = next; return next; }
  undo(): T { const previous = this.past.pop(); if (!previous) return this.value; this.future.push(this.value); this.value = previous; return this.value; }
  redo(): T { const next = this.future.pop(); if (!next) return this.value; this.past.push(this.value); this.value = next; return this.value; }
}
