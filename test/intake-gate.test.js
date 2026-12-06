import test from 'node:test';
import assert from 'node:assert/strict';
import { IntakeGate } from '../public/src/intake-gate.js';

test('reserves the ten-file limit across overlapping selections', () => {
  const gate = new IntakeGate();
  const first = gate.reserve(0, 10, 10);
  assert.deepEqual(first, { generation: 0, acceptedCount: 10, rejectedCount: 0 });

  assert.equal(gate.consume(first.generation), true);
  const concurrent = gate.reserve(1, 10, 3);
  assert.deepEqual(concurrent, { generation: 0, acceptedCount: 0, rejectedCount: 3 });
});

test('stale file parsing cannot update state after the list is cleared', () => {
  const gate = new IntakeGate();
  const ticket = gate.reserve(0, 10, 2);
  assert.equal(gate.consume(ticket.generation), true);

  gate.clear();
  assert.equal(gate.isCurrent(ticket.generation), false);
  assert.equal(gate.consume(ticket.generation), false);

  const afterClear = gate.reserve(0, 10, 10);
  assert.deepEqual(afterClear, { generation: 1, acceptedCount: 10, rejectedCount: 0 });
});
