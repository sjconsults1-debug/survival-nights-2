import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { LevelGrid, ROOM_SPECS, type RoomSpec } from '../src/world/level';
import { RoomSystem } from '../src/systems/RoomSystem';
import type { RoomView } from '../src/world/WorldBuilder';

const level = new LevelGrid();

function makeView(spec: RoomSpec, bedOffset = new THREE.Vector3(0, 0.75, 0)): RoomView {
  const rect = level.roomRect(spec);
  const draw = vi.fn();
  return {
    spec,
    rect,
    center: new THREE.Vector3(rect.centerX, 0, rect.centerZ),
    bedPosition: new THREE.Vector3(rect.centerX + bedOffset.x, bedOffset.y, rect.centerZ + bedOffset.z),
    bed: new THREE.Group(),
    lamp: new THREE.PointLight(),
    sign: { mesh: new THREE.Mesh(), draw },
    door: new THREE.Group(),
    lightScale: 1,
  };
}

function makeSystem(): { rooms: RoomSystem; views: RoomView[] } {
  const views = ROOM_SPECS.map((spec) => makeView(spec));
  return { rooms: new RoomSystem(level, views), views };
}

describe('room claiming', () => {
  it('starts with four unclaimed rooms', () => {
    const { rooms } = makeSystem();
    expect(rooms.total).toBe(4);
    expect(rooms.claimedCount).toBe(0);
    expect(rooms.all().every((room) => room.state === 'unclaimed')).toBe(true);
  });

  it('claims the room the player stands in, from its bed', () => {
    const { rooms, views } = makeSystem();
    const view = views[0];
    const position = new THREE.Vector3(view.rect.centerX, 0, view.rect.centerZ);
    expect(rooms.promptFor(position)).toMatch(/Claim the/);

    const result = rooms.claim('nw', position);
    expect(result.ok).toBe(true);
    expect(rooms.claimedCount).toBe(1);
    expect(rooms.get('nw')?.claimedBy).toBe('player');
    expect(view.lightScale).toBeGreaterThan(1);
    expect(view.sign.draw).toHaveBeenCalledWith(expect.stringContaining('Bunk'), 'CLAIMED', '#8fe0a8');
    expect(rooms.promptFor(position)).toMatch(/is yours/);
  });

  it('never lets a room be claimed twice', () => {
    const { rooms, views } = makeSystem();
    const position = new THREE.Vector3(views[0].rect.centerX, 0, views[0].rect.centerZ);
    expect(rooms.claim('nw', position).ok).toBe(true);
    const second = rooms.claim('nw', position);
    expect(second.ok).toBe(false);
    expect(second.reason).toBe('already-claimed');
    expect(rooms.claimedCount).toBe(1);
  });

  it('refuses a claim from outside the room', () => {
    const { rooms } = makeSystem();
    const corridor = new THREE.Vector3(0, 0, 0);
    const result = rooms.claim('nw', corridor);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('outside-room');
    expect(rooms.claimedCount).toBe(0);
  });

  it('refuses a claim when the player is in the room but not near the bed', () => {
    const { rooms, views } = makeSystem();
    const view = views[0];
    // Bed pushed to one corner, player standing in the opposite one.
    view.bedPosition.set(view.rect.minX + 1, 0.75, view.rect.minZ + 1);
    const position = new THREE.Vector3(view.rect.maxX - 1.2, 0, view.rect.maxZ - 1.2);
    const result = rooms.claim('nw', position);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('too-far');
    expect(rooms.claimTarget(position)).toBeNull();
    expect(rooms.promptFor(position)).toBeNull();
  });

  it('reports unknown rooms instead of throwing', () => {
    const { rooms } = makeSystem();
    expect(rooms.claim('nope', new THREE.Vector3()).reason).toBe('unknown-room');
  });

  it('claims whichever room the interact key is pressed in', () => {
    const { rooms, views } = makeSystem();
    const southEast = views.find((view) => view.spec.id === 'se') as RoomView;
    const position = new THREE.Vector3(southEast.rect.centerX, 0, southEast.rect.centerZ);
    const result = rooms.claimInReach(position);
    expect(result.ok).toBe(true);
    expect(result.room?.spec.id).toBe('se');
    expect(rooms.currentRoom(position)?.spec.id).toBe('se');
  });

  it('resets every room back to unclaimed', () => {
    const { rooms, views } = makeSystem();
    const position = new THREE.Vector3(views[1].rect.centerX, 0, views[1].rect.centerZ);
    rooms.claim('ne', position);
    rooms.reset();
    expect(rooms.claimedCount).toBe(0);
    expect(views[1].lightScale).toBe(1);
    expect(views[1].sign.draw).toHaveBeenLastCalledWith(expect.any(String), 'UNCLAIMED', '#8e9bb0');
  });
});
