/**
 * Room ownership. A room can be claimed exactly once, only while the player is
 * standing inside it, and only by touching its bed.
 */

import * as THREE from 'three';
import type { RoomView } from '../world/WorldBuilder';
import type { LevelGrid, RoomSpec } from '../world/level';

export type RoomState = 'unclaimed' | 'claimed';

export interface RoomRecord {
  spec: RoomSpec;
  view: RoomView;
  state: RoomState;
  claimedBy: 'player' | null;
}

export interface ClaimResult {
  ok: boolean;
  reason?: 'already-claimed' | 'outside-room' | 'too-far' | 'unknown-room';
  room?: RoomRecord;
}

const BED_REACH = 2.6;
const PLAYER_INSIDE_MARGIN = 0.35;

export class RoomSystem {
  private readonly records = new Map<string, RoomRecord>();
  private readonly listeners: ((room: RoomRecord) => void)[] = [];

  constructor(
    private readonly level: LevelGrid,
    rooms: RoomView[],
  ) {
    for (const view of rooms) {
      this.records.set(view.spec.id, { spec: view.spec, view, state: 'unclaimed', claimedBy: null });
    }
  }

  onChange(listener: (room: RoomRecord) => void): void {
    this.listeners.push(listener);
  }

  all(): RoomRecord[] {
    return [...this.records.values()];
  }

  get(id: string): RoomRecord | undefined {
    return this.records.get(id);
  }

  get claimedCount(): number {
    return this.all().filter((room) => room.state === 'claimed').length;
  }

  get total(): number {
    return this.records.size;
  }

  roomAtPosition(position: THREE.Vector3): RoomSpec | null {
    return this.level.roomAt(position.x, position.z, PLAYER_INSIDE_MARGIN);
  }

  /** Room the player is standing in, if any. */
  currentRoom(position: THREE.Vector3): RoomRecord | null {
    const spec = this.roomAtPosition(position);
    return spec ? this.records.get(spec.id) ?? null : null;
  }

  /** Closest claimable bed the player can reach right now. */
  claimTarget(position: THREE.Vector3): RoomRecord | null {
    const inside = this.currentRoom(position);
    if (!inside || inside.state === 'claimed') return null;
    const bed = inside.view.bedPosition;
    const horizontal = Math.hypot(bed.x - position.x, bed.z - position.z);
    const vertical = Math.abs(bed.y - (position.y + 1.1));
    if (horizontal > BED_REACH || vertical > 2.2) return null;
    return inside;
  }

  /** Interaction prompt for the HUD, or null when nothing is in reach. */
  promptFor(position: THREE.Vector3): string | null {
    const target = this.claimTarget(position);
    if (target) return `Claim the ${target.spec.name}`;
    const inside = this.currentRoom(position);
    if (inside && inside.state === 'claimed') return `${inside.spec.name} is yours — hold the line`;
    return null;
  }

  /**
   * Claim a room. Returns a reason instead of throwing so the caller can show a
   * message, and guarantees a room is never claimed twice.
   */
  claim(roomId: string, playerPosition: THREE.Vector3): ClaimResult {
    const record = this.records.get(roomId);
    if (!record) return { ok: false, reason: 'unknown-room' };
    if (record.state === 'claimed') return { ok: false, reason: 'already-claimed', room: record };
    if (this.roomAtPosition(playerPosition)?.id !== roomId) {
      return { ok: false, reason: 'outside-room', room: record };
    }
    const bed = record.view.bedPosition;
    const distance = Math.hypot(bed.x - playerPosition.x, bed.z - playerPosition.z);
    if (distance > BED_REACH) return { ok: false, reason: 'too-far', room: record };

    record.state = 'claimed';
    record.claimedBy = 'player';
    record.view.lightScale = 1.55;
    record.view.sign.draw(
      `Room ${this.roomNumber(record)} — ${record.spec.name}`,
      'CLAIMED',
      '#8fe0a8',
    );
    for (const listener of this.listeners) listener(record);
    return { ok: true, room: record };
  }

  /** Convenience for the interact key: claims whatever is in reach. */
  claimInReach(playerPosition: THREE.Vector3): ClaimResult {
    const target = this.claimTarget(playerPosition);
    if (!target) {
      const inside = this.currentRoom(playerPosition);
      if (inside) return { ok: false, reason: 'already-claimed', room: inside };
      return { ok: false, reason: 'outside-room' };
    }
    return this.claim(target.spec.id, playerPosition);
  }

  private roomNumber(record: RoomRecord): number {
    return [...this.records.keys()].indexOf(record.spec.id) + 1;
  }

  reset(): void {
    for (const record of this.records.values()) {
      record.state = 'unclaimed';
      record.claimedBy = null;
      record.view.lightScale = 1;
      record.view.sign.draw(
        `Room ${this.roomNumber(record)} — ${record.spec.name}`,
        'UNCLAIMED',
        '#8e9bb0',
      );
    }
  }
}
