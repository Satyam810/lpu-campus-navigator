/** Minimal binary min-heap of (priority, value) pairs, for A*. */
export class MinHeap {
  private readonly priorities: number[] = [];
  private readonly values: number[] = [];

  get size(): number {
    return this.values.length;
  }

  push(priority: number, value: number): void {
    this.priorities.push(priority);
    this.values.push(value);
    let i = this.values.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if ((this.priorities[parent] as number) <= priority) break;
      this.swap(i, parent);
      i = parent;
    }
  }

  /** Removes and returns the value with the lowest priority, or undefined when empty. */
  pop(): number | undefined {
    const top = this.values[0];
    const lastPriority = this.priorities.pop();
    const lastValue = this.values.pop();
    if (this.values.length > 0 && lastPriority !== undefined && lastValue !== undefined) {
      this.priorities[0] = lastPriority;
      this.values[0] = lastValue;
      let i = 0;
      for (;;) {
        const left = 2 * i + 1;
        const right = left + 1;
        let smallest = i;
        if (
          left < this.values.length &&
          (this.priorities[left] as number) < (this.priorities[smallest] as number)
        )
          smallest = left;
        if (
          right < this.values.length &&
          (this.priorities[right] as number) < (this.priorities[smallest] as number)
        )
          smallest = right;
        if (smallest === i) break;
        this.swap(i, smallest);
        i = smallest;
      }
    }
    return top;
  }

  private swap(a: number, b: number): void {
    [this.priorities[a], this.priorities[b]] = [
      this.priorities[b] as number,
      this.priorities[a] as number,
    ];
    [this.values[a], this.values[b]] = [this.values[b] as number, this.values[a] as number];
  }
}
