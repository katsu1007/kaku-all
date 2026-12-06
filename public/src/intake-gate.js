export class IntakeGate {
  #reserved = 0;
  #generation = 0;

  reserve(currentCount, limit, requestedCount) {
    const available = Math.max(0, limit - currentCount - this.#reserved);
    const acceptedCount = Math.min(requestedCount, available);
    this.#reserved += acceptedCount;
    return { generation: this.#generation, acceptedCount, rejectedCount: requestedCount - acceptedCount };
  }

  consume(generation) {
    if (generation !== this.#generation || this.#reserved === 0) return false;
    this.#reserved -= 1;
    return true;
  }

  isCurrent(generation) {
    return generation === this.#generation;
  }

  clear() {
    this.#generation += 1;
    this.#reserved = 0;
  }
}
