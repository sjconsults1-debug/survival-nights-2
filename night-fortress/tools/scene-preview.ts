/**
 * Headless scene preview.
 *
 * Builds the same world, player and camera the game builds, then projects the
 * scene graph with `software-render.ts` and writes PNGs. Used to verify the
 * level layout, props and camera framing without a browser.
 *
 *   npm run scene
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import * as THREE from 'three';
import { Resvg } from '@resvg/resvg-js';
import { Physics } from '../src/engine/Physics';
import { Player } from '../src/entities/Player';
import { ThirdPersonCamera } from '../src/engine/ThirdPersonCamera';
import { LevelGrid } from '../src/world/level';
import { buildWorld } from '../src/world/WorldBuilder';
import { GAME_CONFIG } from '../src/config/gameConfig';
import { renderSceneToSvg } from './software-render';

function installCanvasStub(): void {
  const gradient = { addColorStop: () => undefined };
  const context = new Proxy(
    {},
    {
      get: (_target, prop) => {
        if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => gradient;
        if (prop === 'measureText') return () => ({ width: 10 });
        return () => undefined;
      },
      set: () => true,
    },
  );
  (globalThis as unknown as { document: unknown }).document = {
    createElement: () => ({ width: 0, height: 0, getContext: () => context, style: {} }),
  };
}

async function main(): Promise<void> {
  installCanvasStub();
  const level = new LevelGrid();
  const physics = await Physics.create();
  const scene = new THREE.Scene();
  const world = buildWorld(scene, level, physics);

  const spawn = level.cellToWorld(11, 8);
  const player = new Player(physics, scene, { x: spawn.x, y: 0.05, z: spawn.z });
  const camera = new THREE.PerspectiveCamera(
    GAME_CONFIG.camera.fov,
    1600 / 900,
    GAME_CONFIG.camera.near,
    GAME_CONFIG.camera.far,
  );
  const rig = new ThirdPersonCamera(camera, physics);
  rig.setIgnoreCollider(player.collider);

  // Let the player settle so the camera frames a grounded character.
  for (let i = 0; i < 30; i++) {
    player.update(GAME_CONFIG.physicsStep, { x: 0, z: 0, run: false, jump: false });
    physics.step();
  }
  player.sync(1);
  world.update(2.5);

  const shots: { name: string; feet: THREE.Vector3; yaw: number; pitch: number; note: string }[] = [
    {
      name: 'preview-corridor',
      feet: player.root.position.clone(),
      yaw: 0,
      pitch: 0.3,
      note: 'spawn: cross corridor looking north',
    },
    {
      name: 'preview-room',
      feet: new THREE.Vector3(-13, 0.05, -9.5),
      yaw: 0.82,
      pitch: 0.3,
      note: 'Bunk Room, camera looking at the bed',
    },
  ];

  mkdirSync(resolve('docs'), { recursive: true });

  for (const shot of shots) {
    if (!shot.feet.equals(player.root.position)) {
      player.teleport({ x: shot.feet.x, y: shot.feet.y, z: shot.feet.z });
      for (let i = 0; i < 20; i++) {
        player.update(GAME_CONFIG.physicsStep, { x: 0, z: 0, run: false, jump: false });
        physics.step();
      }
      player.sync(1);
    }
    rig.yaw = shot.yaw;
    rig.pitch = shot.pitch;
    rig.distance = shot.name === 'preview-room' ? 4.6 : GAME_CONFIG.camera.distance;
    rig.reset(player.root.position);

    const svg = renderSceneToSvg(scene, camera, {
      width: 1600,
      height: 900,
      skipNames: ['outside-ground', 'room-sign'],
      ambient: 0.34,
    });
    const svgPath = resolve('docs', `${shot.name}.svg`);
    const pngPath = resolve('docs', `${shot.name}.png`);
    mkdirSync(dirname(svgPath), { recursive: true });
    writeFileSync(svgPath, svg);
    const png = new Resvg(svg, { fitTo: { mode: 'width', value: 1600 } }).render().asPng();
    writeFileSync(pngPath, png);
    console.log(`${shot.name}.png  ${png.length} bytes  camera at ${rig.position.toArray().map((v) => v.toFixed(1)).join(', ')}  (${shot.note})`);
  }

  const roomReport = world.rooms
    .map((room) => `${room.spec.name}@(${room.center.x.toFixed(0)},${room.center.z.toFixed(0)})`)
    .join('  ');
  console.log(`rooms: ${roomReport}`);
  console.log(`colliders: ${physics.staticCount}`);
}

await main();
