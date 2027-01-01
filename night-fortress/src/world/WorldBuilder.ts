/**
 * Turns the level grid into meshes, lights and static colliders.
 * Everything here is procedural: no external model or texture files.
 */

import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';
import type { Physics } from '../engine/Physics';
import { LevelGrid, ROOM_SPECS, type RoomSpec, type WorldRect } from './level';
import {
  blanketTexture,
  bloodDecalTexture,
  brickTexture,
  cobwebTexture,
  crateTexture,
  rugTexture,
  stoneFloorTexture,
  wallpaperTexture,
  windowTexture,
  woodFloorTexture,
} from './textures';

export interface SignHandle {
  mesh: THREE.Mesh;
  draw(title: string, subtitle: string, accent?: string): void;
}

export interface RoomView {
  spec: RoomSpec;
  rect: WorldRect;
  center: THREE.Vector3;
  bedPosition: THREE.Vector3;
  bed: THREE.Group;
  lamp: THREE.PointLight;
  sign: SignHandle;
  door: THREE.Group;
  /** Multiplier applied to the room lamp each frame (claimed rooms glow warmer). */
  lightScale: number;
}

export interface BuiltWorld {
  group: THREE.Group;
  rooms: RoomView[];
  dust: THREE.Points;
  update(elapsed: number): void;
  dispose(): void;
}

const WALL = GAME_CONFIG.world.wallHeight;
const CELL = GAME_CONFIG.world.cell;

function standard(color: number, opts: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.02, ...opts });
}

function makeSignTexture(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable for room sign');
  return { canvas, ctx };
}

export function buildWorld(scene: THREE.Scene, level: LevelGrid, physics: Physics): BuiltWorld {
  const root = new THREE.Group();
  root.name = 'house';
  scene.add(root);

  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // ---------- fonts / shared materials ----------
  const woodMat = track(standard(0x9a6a44, { map: track(crateTexture()), roughness: 0.9 }));
  const darkWoodMat = track(standard(0x4a3324, { roughness: 0.9 }));
  const ironMat = track(standard(0x2b2f38, { roughness: 0.6, metalness: 0.55 }));
  const brassMat = track(standard(0xc49a4f, { roughness: 0.4, metalness: 0.7 }));
  const fabricMat = track(standard(0xa85a63, { map: track(blanketTexture()), roughness: 0.95 }));
  const linenMat = track(standard(0xd8d0c0, { roughness: 0.95 }));

  // ---------- floors ----------
  const stone = track(stoneFloorTexture());
  const corridorFloorMat = track(
    new THREE.MeshStandardMaterial({ map: stone, roughness: 0.95, metalness: 0.02, color: 0xb9c0cc }),
  );
  const houseW = level.cols * CELL;
  const houseD = level.rows * CELL;

  // Corridor flooring is built per walkable cell (rooms get their own wooden
  // floor), merged into one mesh so it stays a single draw call and never
  // z-fights with the room floors.
  const corridorCells = level.allWalkableCells().filter(({ cx, cz }) => {
    return !ROOM_SPECS.some(
      (room) => cx >= room.rect.x0 && cx <= room.rect.x1 && cz >= room.rect.z0 && cz <= room.rect.z1,
    );
  });
  const floorPositions: number[] = [];
  const floorNormals: number[] = [];
  const floorUvs: number[] = [];
  const floorIndices: number[] = [];
  corridorCells.forEach(({ cx, cz }, cell) => {
    const x0 = cx * CELL - level.halfWidth;
    const x1 = x0 + CELL;
    const z0 = cz * CELL - level.halfDepth;
    const z1 = z0 + CELL;
    const base = cell * 4;
    floorPositions.push(x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z1);
    floorNormals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    floorUvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    floorIndices.push(base, base + 2, base + 1, base, base + 3, base + 2);
  });
  const groundGeo = track(new THREE.BufferGeometry());
  groundGeo.setAttribute('position', new THREE.Float32BufferAttribute(floorPositions, 3));
  groundGeo.setAttribute('normal', new THREE.Float32BufferAttribute(floorNormals, 3));
  groundGeo.setAttribute('uv', new THREE.Float32BufferAttribute(floorUvs, 2));
  groundGeo.setIndex(floorIndices);
  const ground = new THREE.Mesh(groundGeo, corridorFloorMat);
  ground.receiveShadow = true;
  ground.name = 'floor';
  root.add(ground);

  // Floor slab + outer ground for the "outside" look.
  physics.addStaticBox({ x: 0, y: -0.5, z: 0 }, { x: houseW / 2, y: 0.5, z: houseD / 2 });

  const outsideMat = track(standard(0x121a22, { roughness: 1 }));
  const outside = new THREE.Mesh(track(new THREE.CircleGeometry(90, 48)), outsideMat);
  outside.rotation.x = -Math.PI / 2;
  outside.position.y = -0.06;
  outside.name = 'outside-ground';
  root.add(outside);

  // ---------- room floors + wallpaper liners ----------
  const woodTex = track(woodFloorTexture());
  const wallTex = track(wallpaperTexture());

  const rooms: RoomView[] = [];

  for (const spec of ROOM_SPECS) {
    const rect = level.roomRect(spec);

    const floorMat = track(
      new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.9, color: 0xb59a80 }),
    );
    const floor = new THREE.Mesh(track(new THREE.PlaneGeometry(rect.width, rect.depth)), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(rect.centerX, 0.012, rect.centerZ);
    floor.receiveShadow = true;
    root.add(floor);

    // Wallpaper skin: four planes just inside the stone walls, splitting the
    // wall that carries the doorway so the opening stays see-through.
    const linerMat = track(new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.95, side: THREE.BackSide }));
    const linerMatFront = track(new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.95 }));
    const inset = 0.05;
    const h = WALL - 0.02;
    const addPanel = (w: number, x: number, z: number, rotY: number): void => {
      const panel = new THREE.Mesh(track(new THREE.PlaneGeometry(w, h)), rotY % Math.PI === 0 ? linerMatFront : linerMat);
      panel.position.set(x, h / 2, z);
      panel.rotation.y = rotY;
      panel.receiveShadow = true;
      root.add(panel);
    };
    const doorX = level.cellToWorld(spec.doorway.x, spec.doorway.z).x;
    const doorwayOnNorth = spec.doorway.z < spec.rect.z0;
    const opening = 1.75;
    const doorLeft = doorX - opening / 2;
    const doorRight = doorX + opening / 2;

    // North / south walls (doorway wall gets split into two segments).
    const zNorth = rect.minZ + inset;
    const zSouth = rect.maxZ - inset;
    if (doorwayOnNorth) {
      addPanel(doorLeft - rect.minX, (rect.minX + doorLeft) / 2, zNorth, 0);
      addPanel(rect.maxX - doorRight, (doorRight + rect.maxX) / 2, zNorth, 0);
    } else {
      addPanel(rect.width, rect.centerX, zNorth, 0);
    }
    if (!doorwayOnNorth) {
      addPanel(doorLeft - rect.minX, (rect.minX + doorLeft) / 2, zSouth, Math.PI);
      addPanel(rect.maxX - doorRight, (doorRight + rect.maxX) / 2, zSouth, Math.PI);
    } else {
      addPanel(rect.width, rect.centerX, zSouth, Math.PI);
    }
    // East / west walls.
    addPanel(rect.depth, rect.minX + inset, rect.centerZ, Math.PI / 2);
    addPanel(rect.depth, rect.maxX - inset, rect.centerZ, -Math.PI / 2);

    // Skirting board.
    const skirtMat = track(standard(0x2c2028, { roughness: 0.9 }));
    const skirtGeo = track(new THREE.BoxGeometry(1, 0.16, 0.06));
    const addSkirt = (w: number, x: number, z: number, rotY: number): void => {
      const skirt = new THREE.Mesh(skirtGeo, skirtMat);
      skirt.scale.x = w;
      skirt.position.set(x, 0.08, z);
      skirt.rotation.y = rotY;
      root.add(skirt);
    };
    addSkirt(rect.width, rect.centerX, rect.minZ + 0.1, 0);
    addSkirt(rect.width, rect.centerX, rect.maxZ - 0.1, 0);
    addSkirt(rect.depth, rect.minX + 0.1, rect.centerZ, Math.PI / 2);
    addSkirt(rect.depth, rect.maxX - 0.1, rect.centerZ, Math.PI / 2);

    // Rug
    const rugMat = track(
      new THREE.MeshStandardMaterial({ map: track(rugTexture()), roughness: 0.98, color: 0xa2686f }),
    );
    const rug = new THREE.Mesh(track(new THREE.PlaneGeometry(4.4, 3.2)), rugMat);
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(rect.centerX, 0.03, rect.centerZ + 0.4);
    rug.receiveShadow = true;
    root.add(rug);

    // Bed against the outer wall.
    const bedX = rect.centerX - rect.width * 0.28;
    const bedZ = doorwayOnNorth ? rect.maxZ - 1.35 : rect.minZ + 1.35;
    const bed = new THREE.Group();
    const frame = new THREE.Mesh(track(new THREE.BoxGeometry(1.5, 0.32, 2.15)), darkWoodMat);
    frame.position.y = 0.28;
    frame.castShadow = true;
    frame.receiveShadow = true;
    bed.add(frame);
    const headboard = new THREE.Mesh(track(new THREE.BoxGeometry(1.55, 0.9, 0.16)), darkWoodMat);
    headboard.position.set(0, 0.68, -1.05);
    headboard.castShadow = true;
    bed.add(headboard);
    const mattress = new THREE.Mesh(track(new THREE.BoxGeometry(1.36, 0.26, 1.95)), linenMat);
    mattress.position.set(0, 0.55, 0.04);
    mattress.castShadow = true;
    bed.add(mattress);
    const blanket = new THREE.Mesh(track(new THREE.BoxGeometry(1.42, 0.14, 1.25)), fabricMat);
    blanket.position.set(0, 0.7, 0.36);
    blanket.castShadow = true;
    bed.add(blanket);
    const pillow = new THREE.Mesh(track(new THREE.BoxGeometry(0.8, 0.18, 0.42)), linenMat);
    pillow.position.set(0, 0.74, -0.72);
    pillow.castShadow = true;
    bed.add(pillow);
    bed.position.set(bedX, 0, bedZ);
    root.add(bed);
    physics.addStaticBox({ x: bedX, y: 0.45, z: bedZ }, { x: 0.78, y: 0.45, z: 1.1 });

    // Wardrobe in a corner.
    const wardrobeX = rect.maxX - 1.1;
    const wardrobeZ = doorwayOnNorth ? rect.minZ + 1.05 : rect.maxZ - 1.05;
    const wardrobe = new THREE.Group();
    const body = new THREE.Mesh(track(new THREE.BoxGeometry(1.5, 2.2, 0.7)), woodMat);
    body.position.y = 1.1;
    body.castShadow = true;
    body.receiveShadow = true;
    wardrobe.add(body);
    for (const side of [-1, 1]) {
      const panel = new THREE.Mesh(track(new THREE.BoxGeometry(0.62, 1.8, 0.05)), darkWoodMat);
      panel.position.set(side * 0.36, 1.15, 0.37);
      wardrobe.add(panel);
      const knob = new THREE.Mesh(track(new THREE.SphereGeometry(0.045, 8, 6)), brassMat);
      knob.position.set(side * 0.08, 1.1, 0.42);
      wardrobe.add(knob);
    }
    wardrobe.position.set(wardrobeX, 0, wardrobeZ);
    root.add(wardrobe);
    physics.addStaticBox({ x: wardrobeX, y: 1.1, z: wardrobeZ }, { x: 0.78, y: 1.1, z: 0.38 });

    // Nightstand + candle.
    const stand = new THREE.Mesh(track(new THREE.BoxGeometry(0.55, 0.6, 0.55)), darkWoodMat);
    const standX = bedX + 1.0;
    const standZ = bedZ - 0.7;
    stand.position.set(standX, 0.3, standZ);
    stand.castShadow = true;
    root.add(stand);
    const candle = new THREE.Mesh(track(new THREE.CylinderGeometry(0.05, 0.05, 0.28, 8)), linenMat);
    candle.position.set(standX, 0.74, standZ);
    root.add(candle);
    const flame = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.055, 8, 6)),
      track(new THREE.MeshStandardMaterial({ color: 0xffcf7a, emissive: 0xff9a3c, emissiveIntensity: 3 })),
    );
    flame.position.set(standX, 0.92, standZ);
    root.add(flame);
    physics.addStaticBox({ x: standX, y: 0.3, z: standZ }, { x: 0.3, y: 0.3, z: 0.3 });

    // Floor lamp (real light source for the room).
    const lampX = doorwayOnNorth ? rect.minX + 1.1 : rect.minX + 1.1;
    const lampZ = doorwayOnNorth ? rect.minZ + 1.1 : rect.maxZ - 1.1;
    const lamp = new THREE.PointLight(0xffb877, 7, 15, 1.7);
    lamp.position.set(lampX, 2.35, lampZ);
    lamp.castShadow = false;
    root.add(lamp);
    const pole = new THREE.Mesh(track(new THREE.CylinderGeometry(0.04, 0.05, 2.2, 8)), ironMat);
    pole.position.set(lampX, 1.1, lampZ);
    root.add(pole);
    const shade = new THREE.Mesh(
      track(new THREE.ConeGeometry(0.38, 0.42, 12, 1, true)),
      track(new THREE.MeshStandardMaterial({ color: 0xf3d6a0, emissive: 0xff9c4a, emissiveIntensity: 0.9, side: THREE.DoubleSide })),
    );
    shade.position.set(lampX, 2.32, lampZ);
    root.add(shade);
    physics.addStaticBox({ x: lampX, y: 1.1, z: lampZ }, { x: 0.12, y: 1.1, z: 0.12 });

    // Crate stack + barrel.
    const cratePositions: [number, number, number][] = [
      [rect.maxX - 1.2, 0.4, rect.centerZ + 2.2, ],
      [rect.maxX - 1.2, 1.2, rect.centerZ + 2.2],
      [rect.maxX - 2.2, 0.4, rect.centerZ + 2.5],
    ] as unknown as [number, number, number][];
    for (const [x, y, z] of cratePositions) {
      const crate = new THREE.Mesh(track(new THREE.BoxGeometry(0.8, 0.8, 0.8)), woodMat);
      crate.position.set(x, y, z);
      crate.rotation.y = Math.random() * 0.5;
      crate.castShadow = true;
      crate.receiveShadow = true;
      root.add(crate);
    }
    physics.addStaticBox(
      { x: rect.maxX - 1.5, y: 0.6, z: rect.centerZ + 2.3 },
      { x: 0.85, y: 0.6, z: 0.75 },
    );

    // Wall picture.
    const pictureFrame = new THREE.Mesh(track(new THREE.BoxGeometry(0.9, 1.2, 0.08)), darkWoodMat);
    pictureFrame.position.set(rect.centerX + 1.4, 2.0, rect.minZ + 0.12);
    pictureFrame.castShadow = true;
    root.add(pictureFrame);
    const canvasArt = new THREE.Mesh(
      track(new THREE.PlaneGeometry(0.72, 1.0)),
      track(standard(0x3b4a5a, { roughness: 1 })),
    );
    canvasArt.position.set(rect.centerX + 1.4, 2.0, rect.minZ + 0.17);
    root.add(canvasArt);

    // Doorway: frame + door leaf swung open into the room.
    const doorWorld = level.cellToWorld(spec.doorway.x, spec.doorway.z);
    const doorGroup = new THREE.Group();
    const frameMat = darkWoodMat;
    const leaf = new THREE.Mesh(track(new THREE.BoxGeometry(0.95, 2.0, 0.09)), woodMat);
    leaf.position.set(-0.5, 1.05, 0);
    leaf.castShadow = true;
    const hinge = new THREE.Group();
    hinge.add(leaf);
    hinge.position.set(doorWorld.x + 0.92, 0, doorwayOnNorth ? doorWorld.z - CELL / 2 : doorWorld.z + CELL / 2);
    // Swing the leaf ~100° into the room.
    hinge.rotation.y = doorwayOnNorth ? -1.75 : 1.75;
    doorGroup.add(hinge);
    const framePostGeo = track(new THREE.BoxGeometry(0.16, 2.3, 0.22));
    for (const offset of [-0.95, 0.95]) {
      const post = new THREE.Mesh(framePostGeo, frameMat);
      post.position.set(doorWorld.x + offset, 1.15, doorwayOnNorth ? doorWorld.z + CELL / 2 - 0.6 : doorWorld.z - CELL / 2 + 0.6);
      post.castShadow = true;
      doorGroup.add(post);
    }
    const lintel = new THREE.Mesh(track(new THREE.BoxGeometry(2.1, 0.24, 0.26)), frameMat);
    lintel.position.set(
      doorWorld.x,
      2.42,
      doorwayOnNorth ? doorWorld.z + CELL / 2 - 0.6 : doorWorld.z - CELL / 2 + 0.6,
    );
    lintel.castShadow = true;
    doorGroup.add(lintel);
    root.add(doorGroup);

    // Room sign above the doorway, updated when the room is claimed.
    const signParts = makeSignTexture();
    const signTexture = track(new THREE.CanvasTexture(signParts.canvas));
    signTexture.colorSpace = THREE.SRGBColorSpace;
    const signMat = track(new THREE.MeshBasicMaterial({ map: signTexture, transparent: true }));
    const signMesh = new THREE.Mesh(track(new THREE.PlaneGeometry(2.0, 0.75)), signMat);
    signMesh.name = 'room-sign';
    signMesh.position.set(
      doorWorld.x,
      2.95,
      doorwayOnNorth ? doorWorld.z + CELL / 2 - 0.6 : doorWorld.z - CELL / 2 + 0.6,
    );
    signMesh.rotation.y = doorwayOnNorth ? Math.PI : 0;
    root.add(signMesh);

    const sign: SignHandle = {
      mesh: signMesh,
      draw(title: string, subtitle: string, accent = '#d8c9a8') {
        const { ctx, canvas } = signParts;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = 'rgba(16,12,16,0.92)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.strokeStyle = accent;
        ctx.lineWidth = 6;
        ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
        ctx.fillStyle = '#f2e8d5';
        ctx.font = 'bold 44px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.fillText(title.toUpperCase(), canvas.width / 2, 84);
        ctx.fillStyle = accent;
        ctx.font = '30px Georgia, serif';
        ctx.fillText(subtitle, canvas.width / 2, 140);
        signTexture.needsUpdate = true;
      },
    };
    sign.draw(`Room ${ROOM_SPECS.indexOf(spec) + 1} — ${spec.name}`, 'UNCLAIMED', '#8e9bb0');

    // Cobwebs + blood.
    const webMat = track(
      new THREE.MeshBasicMaterial({ map: track(cobwebTexture()), transparent: true, opacity: 0.75, depthWrite: false }),
    );
    const webGeo = track(new THREE.PlaneGeometry(1.6, 1.6));
    const corners: [number, number, number][] = [
      [rect.minX + 0.8, 2.6, rect.minZ + 0.85, ],
      [rect.maxX - 0.8, 2.6, rect.minZ + 0.85],
      [rect.minX + 0.8, 2.6, rect.maxZ - 0.85],
    ] as unknown as [number, number, number][];
    for (const [x, y, z] of corners) {
      const web = new THREE.Mesh(webGeo, webMat);
      web.position.set(x, y, z);
      web.rotation.y = Math.random() * Math.PI;
      root.add(web);
    }

    const bloodMat = track(
      new THREE.MeshBasicMaterial({
        map: track(bloodDecalTexture()),
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    const blood = new THREE.Mesh(track(new THREE.PlaneGeometry(2.6, 2.6)), bloodMat);
    blood.rotation.x = -Math.PI / 2;
    blood.rotation.z = Math.random() * Math.PI;
    blood.position.set(rect.centerX + 1.2, 0.04, rect.centerZ - 1.1);
    root.add(blood);

    rooms.push({
      spec,
      rect,
      center: new THREE.Vector3(rect.centerX, 0, rect.centerZ),
      bedPosition: new THREE.Vector3(bedX, 0.75, bedZ),
      bed,
      lamp,
      sign,
      door: doorGroup,
      lightScale: 1,
    });
  }

  // ---------- walls (instanced) ----------
  const brickTex = track(brickTexture());
  const wallMat = track(
    new THREE.MeshStandardMaterial({ map: brickTex, roughness: 0.95, metalness: 0.02, color: 0xc8c0c8 }),
  );
  const wallGeo = track(new THREE.BoxGeometry(CELL, WALL, CELL));
  const wallCells: { cx: number; cz: number }[] = [];
  for (let cz = 0; cz < level.rows; cz++) {
    for (let cx = 0; cx < level.cols; cx++) {
      if (level.isWall(cx, cz)) wallCells.push({ cx, cz });
    }
  }
  const wallMesh = new THREE.InstancedMesh(wallGeo, wallMat, wallCells.length);
  wallMesh.castShadow = true;
  wallMesh.receiveShadow = true;
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  wallCells.forEach((cell, index) => {
    const world = level.cellToWorld(cell.cx, cell.cz);
    dummy.position.set(world.x, WALL / 2, world.z);
    dummy.rotation.y = 0;
    dummy.updateMatrix();
    wallMesh.setMatrixAt(index, dummy.matrix);
    const tint = 0.82 + Math.random() * 0.22;
    color.setRGB(tint, tint * 0.96, tint * 0.98);
    wallMesh.setColorAt(index, color);
    physics.addStaticBox({ x: world.x, y: WALL / 2, z: world.z }, { x: CELL / 2, y: WALL / 2, z: CELL / 2 });
  });
  wallMesh.instanceMatrix.needsUpdate = true;
  if (wallMesh.instanceColor) wallMesh.instanceColor.needsUpdate = true;
  root.add(wallMesh);

  // Timber posts in the four corridor corners give the space some depth.
  const postMat = track(standard(0x2a1d18, { roughness: 0.95 }));
  const postGeo = track(new THREE.BoxGeometry(0.26, WALL, 0.26));
  for (const [x, z] of [
    [-4.2, -4.2],
    [4.2, -4.2],
    [-4.2, 4.2],
    [4.2, 4.2],
  ]) {
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(x, WALL / 2, z);
    post.castShadow = true;
    root.add(post);
    physics.addStaticBox({ x, y: WALL / 2, z }, { x: 0.16, y: WALL / 2, z: 0.16 });
  }

  // Corridor props: barrels, crates, sconces, boarded windows.
  const barrelMat = track(standard(0x6b4a30, { map: track(crateTexture()), roughness: 0.9 }));
  const barrelGeo = track(new THREE.CylinderGeometry(0.42, 0.42, 1.0, 12));
  const corridorProps: [number, number][] = [
    [-9.5, 6.2],
    [7.5, -6.2],
    [12.5, 14.2],
    [-16.5, 14.2],
  ];
  for (const [x, z] of corridorProps) {
    const barrel = new THREE.Mesh(barrelGeo, barrelMat);
    barrel.position.set(x, 0.5, z);
    barrel.castShadow = true;
    barrel.receiveShadow = true;
    root.add(barrel);
    physics.addStaticBox({ x, y: 0.5, z }, { x: 0.44, y: 0.5, z: 0.44 });
  }

  const sconceMat = track(standard(0x1f232b, { roughness: 0.6, metalness: 0.5 }));
  const flameMat = track(
    new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xff8a2a, emissiveIntensity: 3.4 }),
  );
  const sconcePositions: [number, number, number][] = [
    [-10, 2.3, 6.6],
    [10, 2.3, 6.6],
    [-10, 2.3, -6.6],
    [10, 2.3, -6.6],
    [0, 2.3, 15.2],
    [0, 2.3, -15.2],
  ];
  for (const [x, y, z] of sconcePositions) {
    const bracket = new THREE.Mesh(track(new THREE.BoxGeometry(0.12, 0.5, 0.12)), sconceMat);
    bracket.position.set(x, y - 0.3, z);
    root.add(bracket);
    const bowl = new THREE.Mesh(track(new THREE.CylinderGeometry(0.16, 0.1, 0.16, 8)), sconceMat);
    bowl.position.set(x, y, z);
    root.add(bowl);
    const flameMesh = new THREE.Mesh(track(new THREE.SphereGeometry(0.11, 8, 6)), flameMat);
    flameMesh.position.set(x, y + 0.16, z);
    root.add(flameMesh);
  }

  // Boarded windows at the ends of the corridor, with a cold night light.
  const windowMat = track(new THREE.MeshBasicMaterial({ map: track(windowTexture()) }));
  const windowGeo = track(new THREE.PlaneGeometry(1.5, 2.0));
  const windowSpots: [number, number, number, number][] = [
    [0, 1.7, -houseD / 2 + 1.02, 0],
    [0, 1.7, houseD / 2 - 1.02, Math.PI],
    [-houseW / 2 + 1.02, 1.7, 0, Math.PI / 2],
    [houseW / 2 - 1.02, 1.7, 0, -Math.PI / 2],
  ];
  for (const [x, y, z, rotY] of windowSpots) {
    const win = new THREE.Mesh(windowGeo, windowMat);
    win.position.set(x, y, z);
    win.rotation.y = rotY;
    root.add(win);
    const glow = new THREE.PointLight(0x6f93c8, 4.5, 12, 1.8);
    glow.position.set(x * 0.92, y + 0.4, z * 0.92);
    root.add(glow);
  }

  // ---------- global lighting ----------
  const hemi = new THREE.HemisphereLight(0x4a5f80, 0x0b0a10, 0.55);
  scene.add(hemi);
  const moon = new THREE.DirectionalLight(0x9fb6e0, 0.75);
  moon.position.set(-26, 34, 18);
  moon.castShadow = true;
  moon.shadow.mapSize.set(GAME_CONFIG.render.shadowMapSize, GAME_CONFIG.render.shadowMapSize);
  moon.shadow.camera.left = -32;
  moon.shadow.camera.right = 32;
  moon.shadow.camera.top = 28;
  moon.shadow.camera.bottom = -28;
  moon.shadow.camera.near = 1;
  moon.shadow.camera.far = 110;
  moon.shadow.bias = -0.0008;
  moon.shadow.normalBias = 0.02;
  scene.add(moon);
  scene.add(moon.target);

  scene.fog = new THREE.FogExp2(0x070a10, GAME_CONFIG.render.fogDensity);
  scene.background = new THREE.Color(0x05070c);

  // Make the new static geometry visible to ray queries (camera boom).
  physics.prime();

  // ---------- floating dust ----------
  const dustCount = 420;
  const dustPositions = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPositions[i * 3] = (Math.random() - 0.5) * (houseW - 4);
    dustPositions[i * 3 + 1] = Math.random() * (WALL - 0.3) + 0.1;
    dustPositions[i * 3 + 2] = (Math.random() - 0.5) * (houseD - 4);
  }
  const dustGeo = track(new THREE.BufferGeometry());
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  const dustMat = track(
    new THREE.PointsMaterial({
      color: 0xd9c9a8,
      size: 0.05,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      sizeAttenuation: true,
    }),
  );
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  scene.add(dust);
  const dustBase = Float32Array.from(dustPositions);

  const world: BuiltWorld = {
    group: root,
    rooms,
    dust,
    update(elapsed: number) {
      const attr = dustGeo.getAttribute('position') as THREE.BufferAttribute;
      const array = attr.array as Float32Array;
      for (let i = 0; i < dustCount; i++) {
        const i3 = i * 3;
        array[i3] = dustBase[i3] + Math.sin(elapsed * 0.25 + i) * 0.5;
        array[i3 + 1] = dustBase[i3 + 1] + Math.sin(elapsed * 0.18 + i * 0.7) * 0.35;
        array[i3 + 2] = dustBase[i3 + 2] + Math.cos(elapsed * 0.22 + i * 0.5) * 0.5;
      }
      attr.needsUpdate = true;
      // Candle-flicker on the room lamps.
      for (let i = 0; i < rooms.length; i++) {
        const lamp = rooms[i].lamp;
        const scale = rooms[i].lightScale;
        lamp.intensity =
          (6.4 + Math.sin(elapsed * 3.1 + i * 2.1) * 0.5 + Math.sin(elapsed * 7.7 + i) * 0.22) * scale;
      }
    },
    dispose() {
      scene.remove(root);
      scene.remove(dust);
      scene.remove(hemi);
      scene.remove(moon);
      scene.remove(moon.target);
      for (const item of disposables) item.dispose();
      root.traverse((child) => {
        if (child instanceof THREE.Mesh || child instanceof THREE.Points) {
          child.geometry.dispose();
        }
      });
      stone.dispose();
      wallTex.dispose();
      woodTex.dispose();
    },
  };

  return world;
}
