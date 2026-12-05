import { describe, expect, it } from 'vitest';
import { LocalTransport } from '../../src/net/localTransport';
import { clearPlayerInputEdges, mergePendingPlayerInput } from '../../src/net/transport';
import type { PlayerInput } from '../../src/sim/types';

function makeInput(overrides: Partial<PlayerInput> = {}): PlayerInput {
  return {
    seq: 1,
    moveX: 0,
    moveY: 0,
    aimAngle: 0,
    fire: false,
    dash: false,
    reload: false,
    interact: false,
    jump: false,
    selectSlot: null,
    ...overrides,
  };
}

describe('player input edge latching across frames', () => {
  it('preserves unconsumed selectSlot and one-shot actions when later rAF frames arrive', () => {
    const first = makeInput({ seq: 1, selectSlot: 1, reload: true, dash: true });
    const second = makeInput({ seq: 2, moveX: 1, selectSlot: null, reload: false, dash: false });
    const merged = mergePendingPlayerInput(first, second);
    expect(merged.seq).toBe(2);
    expect(merged.moveX).toBe(1);
    expect(merged.selectSlot).toBe(1);
    expect(merged.reload).toBe(true);
    expect(merged.dash).toBe(true);

    const cleared = clearPlayerInputEdges(merged);
    expect(cleared.moveX).toBe(1);
    expect(cleared.selectSlot).toBeNull();
    expect(cleared.reload).toBe(false);
    expect(cleared.dash).toBe(false);
  });

  it('applies first-attempt weapon switch on LocalTransport across sub-tick 60Hz frames', () => {
    const transport = new LocalTransport(
      { id: 'human_1', name: 'Tester', color: '#c8ff00', skin: 'ranger' },
      {},
      'river',
      42,
    );
    const world = transport.getEngineWorld();
    const human = world.players.find((p) => p.id === 'human_1')!;
    human.inPlane = false;
    human.isParachuting = false;
    human.inventory.guns[0] = { id: 'ar', ammoInMag: 30 };
    human.inventory.guns[1] = { id: 'shotgun', ammoInMag: 6 };
    human.inventory.activeSlot = 0;

    // Frame 1 (16ms): user clicks slot 1, accumulator < 50ms so tick does not step yet
    transport.sendInput(makeInput({ seq: 1, selectSlot: 1 }));
    transport.tick(0.016);
    expect(human.inventory.activeSlot).toBe(0);

    // Frame 2 (16ms): rAF dispatches empty edge input before simulation tick runs
    transport.sendInput(makeInput({ seq: 2, selectSlot: null }));
    transport.tick(0.016);
    expect(human.inventory.activeSlot).toBe(0);

    // Frame 3 (20ms): accumulator crosses 50ms and engine consumes the latched slot switch
    transport.sendInput(makeInput({ seq: 3, selectSlot: null }));
    transport.tick(0.02);
    expect(human.inventory.activeSlot).toBe(1);
  });
});
