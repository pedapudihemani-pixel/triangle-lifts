import fs from 'node:fs';
import path from 'node:path';

/**
 * Generates 7 true-scale (1:1 meters) architectural PBR glTF 2.0 (.glb) 3D models
 * for TRIANGLE LIFTS so Google ARCore Scene Viewer places them at real size
 * on the homeowner's floor with transparent glass panels, metallic frames,
 * marble floor deck, ceiling light canopy, handrails, and control panel.
 */

const MODELS = [
  {
    id: 'model_01',
    name: 'Capsule Glass Cabin Lift',
    style: 'cylinder',
    width: 1.1,
    depth: 1.2,
    height: 2.45,
    frameColor: [0.46, 0.31, 0.19, 1.0], // warm architectural bronze
    accentColor: [0.76, 0.60, 0.38, 1.0], // champagne gold
    glassColor: [0.78, 0.88, 0.94, 0.28], // panoramic clear glass
    floorColor: [0.92, 0.89, 0.84, 1.0], // warm marble
  },
  {
    id: 'model_02',
    name: 'Hydraulic Lift for Home',
    style: 'box',
    width: 1.05,
    depth: 1.15,
    height: 2.45,
    frameColor: [0.68, 0.70, 0.72, 1.0], // brushed steel
    accentColor: [0.35, 0.26, 0.19, 1.0], // dark walnut/bronze trim
    glassColor: [0.76, 0.87, 0.92, 0.30],
    floorColor: [0.89, 0.86, 0.81, 1.0],
  },
  {
    id: 'model_03',
    name: 'Home Lift with Glass Shaft',
    style: 'box',
    width: 1.1,
    depth: 1.1,
    height: 2.5,
    frameColor: [0.91, 0.89, 0.86, 1.0], // architectural matte white
    accentColor: [0.65, 0.50, 0.34, 1.0],
    glassColor: [0.82, 0.90, 0.95, 0.26],
    floorColor: [0.85, 0.81, 0.75, 1.0],
  },
  {
    id: 'model_04',
    name: 'Pneumatic Vacuum Home Lift',
    style: 'cylinder',
    width: 0.95,
    depth: 0.95,
    height: 2.55,
    frameColor: [0.22, 0.19, 0.17, 1.0], // matte charcoal bronze
    accentColor: [0.72, 0.56, 0.38, 1.0],
    glassColor: [0.80, 0.90, 0.96, 0.24], // 360 polycarbonate tube
    floorColor: [0.30, 0.27, 0.24, 1.0],
  },
  {
    id: 'model_05',
    name: 'Compact Under-Stair Lift',
    style: 'box',
    width: 0.9,
    depth: 1.0,
    height: 2.25,
    frameColor: [0.40, 0.32, 0.25, 1.0], // warm espresso bronze
    accentColor: [0.78, 0.65, 0.45, 1.0],
    glassColor: [0.78, 0.86, 0.91, 0.30],
    floorColor: [0.88, 0.84, 0.78, 1.0],
  },
  {
    id: 'model_06',
    name: 'Panoramic Glass Shaft Lift',
    style: 'box',
    width: 1.15,
    depth: 1.25,
    height: 2.55,
    frameColor: [0.74, 0.76, 0.78, 1.0], // mirror stainless
    accentColor: [0.20, 0.20, 0.22, 1.0],
    glassColor: [0.75, 0.88, 0.95, 0.24],
    floorColor: [0.93, 0.91, 0.88, 1.0],
  },
  {
    id: 'model_07',
    name: 'Hydraulic Lifts — Premium Luxury',
    style: 'box',
    width: 1.2,
    depth: 1.4,
    height: 2.6,
    frameColor: [0.78, 0.62, 0.36, 1.0], // champagne gold
    accentColor: [0.18, 0.14, 0.11, 1.0], // obsidian espresso
    glassColor: [0.82, 0.78, 0.70, 0.32], // smoked bronze glass
    floorColor: [0.18, 0.15, 0.13, 1.0], // dark emperador marble
  },
];

function createBoxGeometry(cx, cy, cz, sx, sy, sz) {
  const hx = sx / 2;
  const hy = sy / 2;
  const hz = sz / 2;
  const faces = [
    // +Z front
    { n: [0, 0, 1], v: [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]] },
    // -Z back
    { n: [0, 0, -1], v: [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]] },
    // +X right
    { n: [1, 0, 0], v: [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]] },
    // -X left
    { n: [-1, 0, 0], v: [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]] },
    // +Y top
    { n: [0, 1, 0], v: [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz]] },
    // -Y bottom
    { n: [0, -1, 0], v: [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]] },
  ];

  const positions = [];
  const normals = [];
  const indices = [];
  let base = 0;

  for (const face of faces) {
    for (const [vx, vy, vz] of face.v) {
      positions.push(cx + vx, cy + vy, cz + vz);
      normals.push(...face.n);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    base += 4;
  }

  return { positions, normals, indices };
}

function createCylinderGeometry(cx, cy, cz, radius, height, segments = 32, openEnded = false) {
  const hy = height / 2;
  const positions = [];
  const normals = [];
  const indices = [];

  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const x = cx + cos * radius;
    const z = cz + sin * radius;

    positions.push(x, cy - hy, z);
    normals.push(cos, 0, sin);
    positions.push(x, cy + hy, z);
    normals.push(cos, 0, sin);
  }

  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b, b, c, d);
  }

  if (!openEnded) {
    // Top cap
    const topCenter = positions.length / 3;
    positions.push(cx, cy + hy, cz);
    normals.push(0, 1, 0);
    for (let i = 0; i <= segments; i++) {
      const theta = (i / segments) * Math.PI * 2;
      positions.push(cx + Math.cos(theta) * radius, cy + hy, cz + Math.sin(theta) * radius);
      normals.push(0, 1, 0);
    }
    for (let i = 0; i < segments; i++) {
      indices.push(topCenter, topCenter + 1 + i, topCenter + 2 + i);
    }

    // Bottom cap
    const botCenter = positions.length / 3;
    positions.push(cx, cy - hy, cz);
    normals.push(0, -1, 0);
    for (let i = 0; i <= segments; i++) {
      const theta = (i / segments) * Math.PI * 2;
      positions.push(cx + Math.cos(theta) * radius, cy - hy, cz + Math.sin(theta) * radius);
      normals.push(0, -1, 0);
    }
    for (let i = 0; i < segments; i++) {
      indices.push(botCenter, botCenter + 2 + i, botCenter + 1 + i);
    }
  }

  return { positions, normals, indices };
}

function mergeGeometries(geos) {
  const positions = [];
  const normals = [];
  const indices = [];
  let vertexOffset = 0;

  for (const g of geos) {
    positions.push(...g.positions);
    normals.push(...g.normals);
    for (const idx of g.indices) {
      indices.push(idx + vertexOffset);
    }
    vertexOffset += g.positions.length / 3;
  }

  return { positions, normals, indices };
}

function buildLiftMeshes(spec) {
  const { width: w, depth: d, height: h, style } = spec;
  const frameGeos = [];
  const accentGeos = [];
  const glassGeos = [];
  const floorGeos = [];
  const lightGeos = [];

  if (style === 'cylinder') {
    const r = Math.min(w, d) / 2;
    // Base marble platform & metallic plinth
    frameGeos.push(createCylinderGeometry(0, 0.04, 0, r + 0.03, 0.08, 36));
    floorGeos.push(createCylinderGeometry(0, 0.09, 0, r - 0.01, 0.03, 36));

    // Top architectural canopy & crown ring
    frameGeos.push(createCylinderGeometry(0, h - 0.06, 0, r + 0.03, 0.12, 36));
    accentGeos.push(createCylinderGeometry(0, h - 0.13, 0, r + 0.015, 0.03, 36));
    lightGeos.push(createCylinderGeometry(0, h - 0.135, 0, r * 0.65, 0.02, 28));

    // 4 vertical structural mullions around the panoramic glass cylinder
    for (let i = 0; i < 4; i++) {
      const angle = (i * Math.PI) / 2 + Math.PI / 4;
      const px = Math.cos(angle) * (r - 0.02);
      const pz = Math.sin(angle) * (r - 0.02);
      frameGeos.push(createCylinderGeometry(px, h / 2, pz, 0.032, h - 0.12, 14));
    }

    // Mid-height metallic handrail ring & control column inside
    accentGeos.push(createBoxGeometry(0, 1.0, -r + 0.09, r * 1.1, 0.035, 0.035));
    accentGeos.push(createBoxGeometry(r * 0.55, 1.15, -r * 0.45, 0.12, 0.34, 0.04));

    // 360-degree panoramic curved glass cylinder
    glassGeos.push(createCylinderGeometry(0, h / 2, 0, r - 0.025, h - 0.22, 40, true));
  } else {
    const hw = w / 2;
    const hd = d / 2;
    const post = 0.065;

    // Base plinth & marble deck
    frameGeos.push(createBoxGeometry(0, 0.045, 0, w + 0.04, 0.09, d + 0.04));
    floorGeos.push(createBoxGeometry(0, 0.10, 0, w - 0.04, 0.025, d - 0.04));

    // Top canopy + warm LED ceiling panel
    frameGeos.push(createBoxGeometry(0, h - 0.06, 0, w + 0.04, 0.12, d + 0.04));
    accentGeos.push(createBoxGeometry(0, h - 0.13, 0, w - 0.02, 0.025, d - 0.02));
    lightGeos.push(createBoxGeometry(0, h - 0.145, 0, w * 0.65, 0.015, d * 0.65));

    // 4 vertical corner columns
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        frameGeos.push(
          createBoxGeometry(
            sx * (hw - post / 2),
            h / 2,
            sz * (hd - post / 2),
            post,
            h - 0.12,
            post,
          ),
        );
      }
    }

    // Front glass door frame vertical divider & sleek door handle
    accentGeos.push(createBoxGeometry(0, h / 2, hd - 0.025, 0.03, h - 0.22, 0.03));
    accentGeos.push(createBoxGeometry(0.11, 1.12, hd + 0.01, 0.022, 0.42, 0.025));

    // Back structural hydraulic guide rail column & interior control panel
    accentGeos.push(createBoxGeometry(0, h / 2, -hd + 0.04, 0.24, h - 0.22, 0.06));
    accentGeos.push(createBoxGeometry(hw - 0.06, 1.15, 0, 0.035, 0.42, 0.15));
    // Interior handrail on back wall
    accentGeos.push(createBoxGeometry(0, 0.96, -hd + 0.10, w - 0.22, 0.035, 0.035));

    // 4 panoramic glass walls (front, back, left, right)
    const glassH = h - 0.24;
    glassGeos.push(createBoxGeometry(0, h / 2, hd - 0.025, w - post * 2, glassH, 0.016));
    glassGeos.push(createBoxGeometry(0, h / 2, -hd + 0.025, w - post * 2, glassH, 0.016));
    glassGeos.push(createBoxGeometry(-hw + 0.025, h / 2, 0, 0.016, glassH, d - post * 2));
    glassGeos.push(createBoxGeometry(hw - 0.025, h / 2, 0, 0.016, glassH, d - post * 2));
  }

  return [
    { name: 'Frame', material: 0, geo: mergeGeometries(frameGeos) },
    { name: 'Accent', material: 1, geo: mergeGeometries(accentGeos) },
    { name: 'Floor', material: 2, geo: mergeGeometries(floorGeos) },
    { name: 'CeilingLight', material: 3, geo: mergeGeometries(lightGeos) },
    { name: 'Glass', material: 4, geo: mergeGeometries(glassGeos) },
  ];
}

function encodeGlb(spec) {
  const parts = buildLiftMeshes(spec);
  const chunks = [];
  const bufferViews = [];
  const accessors = [];
  const primitives = [];
  let byteOffset = 0;

  function appendBuffer(typedArray, target) {
    const raw = Buffer.from(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
    const pad = (4 - (raw.length % 4)) % 4;
    const padded = pad > 0 ? Buffer.concat([raw, Buffer.alloc(pad)]) : raw;
    const viewIndex = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset,
      byteLength: raw.length,
      ...(target ? { target } : {}),
    });
    chunks.push(padded);
    byteOffset += padded.length;
    return viewIndex;
  }

  for (const part of parts) {
    const { positions, normals, indices } = part.geo;
    if (positions.length === 0) continue;

    const posArr = new Float32Array(positions);
    const normArr = new Float32Array(normals);
    const idxArr = new Uint32Array(indices);

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < posArr.length; i += 3) {
      if (posArr[i] < minX) minX = posArr[i];
      if (posArr[i + 1] < minY) minY = posArr[i + 1];
      if (posArr[i + 2] < minZ) minZ = posArr[i + 2];
      if (posArr[i] > maxX) maxX = posArr[i];
      if (posArr[i + 1] > maxY) maxY = posArr[i + 1];
      if (posArr[i + 2] > maxZ) maxZ = posArr[i + 2];
    }

    const posView = appendBuffer(posArr, 34962);
    const normView = appendBuffer(normArr, 34962);
    const idxView = appendBuffer(idxArr, 34963);

    const posAcc = accessors.length;
    accessors.push({
      bufferView: posView,
      componentType: 5126,
      count: posArr.length / 3,
      type: 'VEC3',
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
    });

    const normAcc = accessors.length;
    accessors.push({
      bufferView: normView,
      componentType: 5126,
      count: normArr.length / 3,
      type: 'VEC3',
    });

    const idxAcc = accessors.length;
    accessors.push({
      bufferView: idxView,
      componentType: 5125,
      count: idxArr.length,
      type: 'SCALAR',
    });

    primitives.push({
      attributes: {
        POSITION: posAcc,
        NORMAL: normAcc,
      },
      indices: idxAcc,
      material: part.material,
    });
  }

  const binBuffer = Buffer.concat(chunks);

  const gltf = {
    asset: {
      version: '2.0',
      generator: 'TRIANGLE LIFTS 3D Architectural Generator',
    },
    scene: 0,
    scenes: [{ name: spec.name, nodes: [0] }],
    nodes: [{ name: spec.name, mesh: 0 }],
    meshes: [{ name: spec.name, primitives }],
    materials: [
      {
        name: 'FrameMetal',
        pbrMetallicRoughness: {
          baseColorFactor: spec.frameColor,
          metallicFactor: 0.78,
          roughnessFactor: 0.28,
        },
      },
      {
        name: 'AccentTrim',
        pbrMetallicRoughness: {
          baseColorFactor: spec.accentColor,
          metallicFactor: 0.85,
          roughnessFactor: 0.22,
        },
      },
      {
        name: 'MarbleFloor',
        pbrMetallicRoughness: {
          baseColorFactor: spec.floorColor,
          metallicFactor: 0.08,
          roughnessFactor: 0.25,
        },
      },
      {
        name: 'CeilingLight',
        pbrMetallicRoughness: {
          baseColorFactor: [1.0, 0.96, 0.86, 1.0],
          metallicFactor: 0.0,
          roughnessFactor: 0.4,
        },
        emissiveFactor: [0.95, 0.88, 0.72],
      },
      {
        name: 'ArchitecturalGlass',
        pbrMetallicRoughness: {
          baseColorFactor: spec.glassColor,
          metallicFactor: 0.15,
          roughnessFactor: 0.06,
        },
        alphaMode: 'BLEND',
        doubleSided: true,
      },
    ],
    buffers: [{ byteLength: binBuffer.length }],
    bufferViews,
    accessors,
  };

  let jsonBuf = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  if (jsonPad > 0) {
    jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);
  }

  const totalLength = 12 + 8 + jsonBuf.length + 8 + binBuffer.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // 'glTF'
  header.writeUInt32LE(2, 4); // version 2
  header.writeUInt32LE(totalLength, 8);

  const jsonChunkHeader = Buffer.alloc(8);
  jsonChunkHeader.writeUInt32LE(jsonBuf.length, 0);
  jsonChunkHeader.writeUInt32LE(0x4e4f534a, 4); // 'JSON'

  const binChunkHeader = Buffer.alloc(8);
  binChunkHeader.writeUInt32LE(binBuffer.length, 0);
  binChunkHeader.writeUInt32LE(0x004e4942, 4); // 'BIN\0'

  return Buffer.concat([
    header,
    jsonChunkHeader,
    jsonBuf,
    binChunkHeader,
    binBuffer,
  ]);
}

const outDir = path.resolve(process.cwd(), 'public', 'models-3d');
fs.mkdirSync(outDir, { recursive: true });

for (const spec of MODELS) {
  const glb = encodeGlb(spec);
  const outPath = path.join(outDir, `${spec.id}.glb`);
  fs.writeFileSync(outPath, glb);
  console.log(`Generated ${spec.id}.glb (${(glb.length / 1024).toFixed(1)} KB) — ${spec.name}`);
}
