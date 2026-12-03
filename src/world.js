import * as THREE from 'three';
import { SVGRenderer, SVGObject } from 'three/addons/renderers/SVGRenderer.js';
import { MENU, SHOP_SIZES } from './simulation.js';

/** Navigation uses display units; the walkable interior is a schematic, not a measured floor plan. */
export const WORLD_LAYOUT = Object.freeze({
  bounds: { minX: -5.5, maxX: 5.5, minZ: -6.5, maxZ: 6.5 },
  start: { x: -0.65, z: 4.9, yaw: 0, pitch: -0.04 },
  tables: [
    { id: 1, x: 1, z: -3.6 }, { id: 2, x: 3.65, z: -3.6 },
    { id: 3, x: 1, z: 0.3 }, { id: 4, x: 3.65, z: 0.3 },
    { id: 5, x: 1, z: 3.7 }, { id: 6, x: 3.65, z: 3.7 },
  ],
  stations: {
    coffee: { x: -2.62, z: -2.1 }, kitchen: { x: -2.62, z: -4.4 },
    register: { x: -2.62, z: 0.3 }, sink: { x: -2.62, z: 2.5 },
    storage: { x: -4.25, z: 5.35 }, door: { x: 3.8, z: 6.15 },
  },
});

// Two chairs on each long side leave both service aisles free.
const seatOffsets = [
  { x: -0.42, z: -0.84, rotation: 0 }, { x: -0.42, z: 0.84, rotation: Math.PI },
  { x: 0.42, z: -0.84, rotation: 0 }, { x: 0.42, z: 0.84, rotation: Math.PI },
];
const partySize = customer => Math.max(1, Math.min(4, Math.floor(Number(customer?.quantity ?? customer?.partySize) || 1)));

export function createCafeWorld({ canvas, onError } = {}) {
  let renderer;
  let rendererType = 'webgl';
  try {
    let context = null;
    try { context = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' }); } catch { /* The portable renderer below does not require a GPU. */ }
    if (context) renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true, alpha: false, powerPreference: 'high-performance' });
    else {
      rendererType = 'svg';
      renderer = new SVGRenderer();
      renderer.setQuality('low'); renderer.setPrecision(1);
      renderer.shadowMap = { enabled: false };
      renderer.capabilities = { getMaxAnisotropy: () => 1 };
      renderer.dispose = () => renderer.domElement.remove();
      const element = renderer.domElement;
      element.setAttribute('aria-hidden', 'true'); element.classList.add('world-software-renderer');
      Object.assign(element.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block', pointerEvents: 'none' });
      canvas.insertAdjacentElement('afterend', element);
    }
  } catch (error) {
    onError?.(error);
    throw error;
  }
  renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.16;
  renderer.shadowMap.enabled = rendererType === 'webgl';
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#c7d7cb');
  scene.fog = new THREE.Fog('#dce2d4', 19, 48);
  const camera = new THREE.PerspectiveCamera(66, 1, 0.06, 70);
  camera.rotation.order = 'YXZ';
  scene.add(camera);
  const player = { ...WORLD_LAYOUT.start, y: 1.62 };
  const geometryCache = new Map();
  const materials = new Set();
  const textures = new Set();
  const colliders = [];
  const occluders = [];
  const targets = [];
  const svgLabels = [];
  const customers = new Map();
  const tableVisuals = new Map();
  let activeTableIds = new Set(SHOP_SIZES.small.tableIds);
  let activeSizeId = '';
  const expansionDividers = new Map();
  const lights = [];
  const vector = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const projected = new THREE.Vector3();
  const raycaster = new THREE.Raycaster();
  let state = null;
  let elapsed = 0;
  let walkAmount = 0;
  let lastHand = '';
  let quality = 'high';
  let lastSvgFrame = -Infinity;
  let viewportHeight = 844;
  let renderDirty = true;
  let lastVisualKey = '';
  let lastEquipmentKey = '';
  let lastMenuKey = '';
  let menuCatalog = MENU;
  let catalogKey = '';
  let menuDefinitions = new Map(MENU.map(item=>[item.id,item]));

  const mat = (color, options = {}) => {
    const { roughness, metalness, emissive, emissiveIntensity, ...portableOptions } = options;
    const material = rendererType === 'svg'
      ? new THREE.MeshBasicMaterial({ color, ...portableOptions })
      : new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0, ...options });
    materials.add(material);
    return material;
  };
  const palette = {
    plaster: mat('#e7e2d4'), ceiling: mat('#eee8dc'), forest: mat('#264d3f'),
    tile: mat('#386251', { roughness: 0.24 }), dark: mat('#23342d'),
    oak: mat('#b7834a'), woodEdge: mat('#8e6037'), woodLight: mat('#d4ad75'),
    walnut: mat('#714e32'), brass: mat('#c2a16b', { metalness: 0.65, roughness: 0.3 }),
    ceramic: mat('#f6f1df', { roughness: 0.25 }), silver: mat('#abb5af', { metalness: 0.75, roughness: 0.25 }),
    espresso: mat('#1d3934', { roughness: 0.32, metalness: 0.2 }), terracotta: mat('#ba6c4e'),
    leaves: mat('#416a38'), leafLight: mat('#72935a'), soil: mat('#3c3328'),
    coffee: mat('#462d20', { roughness: 0.18 }), latte: mat('#ba8754', { roughness: 0.18 }), matcha: mat('#78924d', { roughness: 0.18 }), black: mat('#17221d'), bread: mat('#d49c57'),
    crust: mat('#a86936'), cream: mat('#f5e8c4'), goldLight: mat('#ffe2a0', { emissive: '#ffc57a', emissiveIntensity: 0.8 }),
  };

  function geo(key, make) {
    if (!geometryCache.has(key)) geometryCache.set(key, make());
    return geometryCache.get(key);
  }
  function mesh(geometry, material, x = 0, y = 0, z = 0, parent = scene) {
    const object = new THREE.Mesh(geometry, material);
    object.position.set(x, y, z);
    object.castShadow = true;
    object.receiveShadow = true;
    parent.add(object);
    return object;
  }
  function box(w, h, d, material, x, y, z, parent = scene) {
    const segments = value => rendererType === 'svg' ? Math.min(6, Math.max(1, Math.ceil(value / 2))) : 1;
    return mesh(geo(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d, segments(w), segments(h), segments(d))), material, x, y, z, parent);
  }
  function cylinder(top, bottom, h, material, x, y, z, parent = scene, segments = 16) {
    if (rendererType === 'svg') segments = Math.min(segments, 8);
    return mesh(geo(`c${top},${bottom},${h},${segments}`, () => new THREE.CylinderGeometry(top, bottom, h, segments)), material, x, y, z, parent);
  }
  function sphere(radius, material, x, y, z, parent = scene, scale = null) {
    const object = mesh(geo(`s${radius}`, () => new THREE.SphereGeometry(radius, rendererType === 'svg' ? 6 : 12, rendererType === 'svg' ? 4 : 8)), material, x, y, z, parent);
    if (scale) object.scale.set(...scale);
    return object;
  }
  function roundBox(w, h, d, radius, material, x, y, z, parent = scene) {
    if (rendererType === 'svg') return box(w, h, d, material, x, y, z, parent);
    const key = `r${w},${h},${d},${radius}`;
    const geometry = geo(key, () => {
      const r = Math.min(radius, w / 2, h / 2);
      const shape = new THREE.Shape();
      shape.moveTo(-w / 2 + r, -h / 2);
      shape.lineTo(w / 2 - r, -h / 2);
      shape.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
      shape.lineTo(w / 2, h / 2 - r);
      shape.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
      shape.lineTo(-w / 2 + r, h / 2);
      shape.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
      shape.lineTo(-w / 2, -h / 2 + r);
      shape.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
      const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: true, bevelSegments: 1, steps: 1, bevelSize: 0.015, bevelThickness: 0.015, curveSegments: 3 });
      g.translate(0, 0, -d / 2);
      return g;
    });
    return mesh(geometry, material, x, y, z, parent);
  }
  function solid(x, z, w, d, tableId = null) { colliders.push({ x, z, w: w / 2, d: d / 2, tableId }); }
  function wall(w, h, d, material, x, y, z) {
    const object = box(w, h, d, material, x, y, z);
    occluders.push(object);
    return object;
  }
  function target(id, type, label, x, y, z, tableId) {
    targets.push({ id, type, label, tableId, position: new THREE.Vector3(x, y, z) });
  }
  // SVGRenderer projects ordinary meshes. Expand only the reduced detail set;
  // GPU-capable devices retain efficient InstancedMesh rendering unchanged.
  function addInstances(instances, parent = scene, stride = 1) {
    if (rendererType === 'webgl') { parent.add(instances); return; }
    const group = new THREE.Group(); parent.add(group);
    const transform = new THREE.Matrix4();
    for (let i = 0; i < instances.count; i += stride) {
      instances.getMatrixAt(i, transform);
      const material = instances.instanceColor && i % 5 === 0 ? palette.woodLight : instances.material;
      const item = new THREE.Mesh(instances.geometry, material);
      transform.decompose(item.position, item.quaternion, item.scale); group.add(item);
    }
  }
  function textureCanvas(w, h, draw) {
    const element = document.createElement('canvas');
    element.width = w; element.height = h;
    draw(element.getContext('2d'), w, h);
    const texture = new THREE.CanvasTexture(element);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    textures.add(texture);
    return texture;
  }
  function sign(lines, w, h, x, y, z, options = {}) {
    const draw = (entries, ctx, cw, ch) => {
      ctx.fillStyle = options.bg || '#254c3e'; ctx.fillRect(0, 0, cw, ch);
      if (options.border !== false) {
        ctx.strokeStyle = options.fg || '#ead9b6'; ctx.lineWidth = 3;
        ctx.strokeRect(17, 17, cw - 34, ch - 34);
      }
      const rows = Array.isArray(entries) ? entries : [entries];
      rows.forEach((line, i) => {
        const entry = typeof line === 'string' ? { text: line } : line;
        ctx.font = `${entry.weight || 500} ${entry.size || Math.round(ch / (rows.length + 2))}px ${entry.serif ? 'Georgia, serif' : 'sans-serif'}`;
        ctx.fillStyle = entry.color || options.fg || '#f1e5cb';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(entry.text, cw / 2, entry.y === undefined ? ch * (i + 1) / (rows.length + 1) : ch * entry.y, cw - 50);
      });
    };
    const texture = textureCanvas(768, Math.round(768 * h / w), (ctx, cw, ch) => draw(lines, ctx, cw, ch));
    const material = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide, toneMapped: false });
    materials.add(material);
    const panel = mesh(geo(`p${w},${h}`, () => new THREE.PlaneGeometry(w, h)), material, x, y, z, options.parent || scene);
    if (rendererType === 'svg') {
      material.color.set(options.bg || '#254c3e');
      const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      const image = document.createElementNS('http://www.w3.org/2000/svg', 'image');
      image.setAttribute('href', texture.image.toDataURL()); group.appendChild(image);
      const object = new SVGObject(group); object.position.z = 0.004; panel.add(object);
      svgLabels.push({ panel, object, image, w, h });
    }
    panel.userData.setLines = entries => {
      const element = texture.image;
      draw(entries, element.getContext('2d'), element.width, element.height);
      texture.needsUpdate = true;
      const label = svgLabels.find(item => item.panel === panel);
      if (label) label.image.setAttribute('href', element.toDataURL());
      renderDirty = true;
    };
    return panel;
  }
  function shadow(x, z, sx, sz, parent = scene, y = 0.012) {
    const material = new THREE.MeshBasicMaterial({ color: '#24312a', transparent: true, opacity: 0.1, depthWrite: false });
    materials.add(material);
    const object = mesh(geo('contact', () => new THREE.CircleGeometry(1, 24)), material, x, y, z, parent);
    object.rotation.x = -Math.PI / 2; object.scale.set(sx, sz, 1); object.castShadow = false; object.receiveShadow = false;
    return object;
  }

  // Warm daylight; a single shadow source keeps the mobile render affordable.
  scene.add(new THREE.HemisphereLight('#fff4de', '#7b8b72', 2.05));
  if (rendererType === 'svg') scene.add(new THREE.AmbientLight('#b8b09b'));
  const sun = new THREE.DirectionalLight('#fff0c9', 2.8);
  if (rendererType === 'svg') sun.intensity = 0.72;
  sun.position.set(8, 8, 4); sun.target.position.set(-1, 0, -2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 11, bottom: -10, near: 0.5, far: 30 });
  sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
  lights.push(sun);

  // Individual oak planks are instanced; the room remains detailed at one draw call.
  const plankGeometry = geo('plank', () => new THREE.BoxGeometry(0.405, 0.045, 1.6));
  const planks = new THREE.InstancedMesh(plankGeometry, palette.oak, 28 * 9);
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  let plankIndex = 0;
  for (let ix = 0; ix < 28; ix++) {
    for (let iz = 0; iz < 9; iz++) {
      matrix.makeTranslation(-5.47 + ix * 0.405, -0.025, -6.2 + iz * 1.6 + (ix % 2) * 0.36);
      planks.setMatrixAt(plankIndex, matrix);
      color.set('#b88c59').multiplyScalar(0.9 + ((ix * 17 + iz * 7) % 11) / 45);
      planks.setColorAt(plankIndex++, color);
    }
  }
  planks.receiveShadow = true; addInstances(planks, scene, 2);
  box(11.4, 0.08, 13.4, palette.woodEdge, 0, -0.09, 0);
  wall(0.2, 3.9, 13.2, palette.plaster, -5.55, 1.95, 0);
  wall(11.2, 3.9, 0.2, palette.plaster, 0, 1.95, -6.55);
  wall(6.7, 3.9, 0.2, palette.plaster, -2.2, 1.95, 6.55);
  wall(0.95, 3.9, 0.2, palette.plaster, 5.12, 1.95, 6.55);
  box(11.2, 0.12, 13.2, palette.ceiling, 0, 3.95, 0);
  box(0.1, 1.1, 13, palette.forest, -5.4, 0.55, 0);
  box(11, 1.1, 0.09, palette.forest, 0, 0.55, -6.4);
  box(11, 0.075, 0.12, palette.woodEdge, 0, 1.1, -6.35);
  box(0.14, 0.075, 13, palette.woodEdge, -5.34, 1.1, 0);
  for (const x of [-4.6, -0.4, 4]) box(0.17, 0.21, 13, palette.walnut, x, 3.78, 0);
  for (const z of [-5.9, -1.5, 2.9]) box(10.9, 0.16, 0.16, palette.walnut, 0, 3.78, z);

  // Floor-to-ceiling glazing, frame shadows and a quiet planted street outside.
  wall(0.14, 0.52, 13.1, palette.forest, 5.5, 0.26, 0);
  wall(0.15, 0.4, 13.1, palette.plaster, 5.5, 3.7, 0);
  const glass = mat('#b4d5c6', { transparent: true, opacity: 0.11, roughness: 0.05, metalness: 0.15, depthWrite: false });
  for (let z = -6.2; z <= 6.3; z += 2.5) {
    box(0.12, 3.4, 0.12, palette.dark, 5.45, 2.1, z);
    if (z < 6) {
      box(0.025, 2.95, 2.37, glass, 5.5, 2.02, z + 1.25).castShadow = false;
      box(0.16, 0.07, 2.4, palette.dark, 5.43, 1.75, z + 1.25);
    }
  }
  box(0.24, 0.07, 12.7, palette.oak, 5.33, 0.53, 0);
  const ground = mat('#93a579');
  box(28, 0.12, 42, ground, 15, -0.13, 0);
  box(2.7, 0.035, 30, mat('#b7b6a1'), 7.1, -0.035, 0);
  box(3.5, 0.04, 35, mat('#b4b7af'), 10.3, -0.03, 0);
  for (const z of [-10, -3, 5, 13]) {
    cylinder(0.14, 0.2, 3.8, palette.walnut, 9.1, 1.9, z);
    sphere(2.1, palette.leaves, 9.1, 4.2, z, scene, [0.9, 1.1, 0.9]);
    sphere(1.65, palette.leafLight, 9.6, 4.8, z + 0.5);
  }
  for (let i = 0; i < 5; i++) {
    const building = mat(['#c9b69b', '#c4cbb9', '#b3c0b5'][i % 3]);
    box(5, 6 + (i % 2), 5.7, building, 17, 3, -13 + i * 6.1);
    for (const yy of [1.7, 3.8]) for (const zz of [-1.6, 0, 1.6]) box(0.02, 1.1, 0.85, palette.dark, 14.48, yy, -13 + i * 6.1 + zz);
  }

  // Main service counter, fluted timber frontage and green tiled splashback.
  const counter = roundBox(1.2, 0.98, 9, 0.09, palette.forest, -3.3, 0.49, -0.95);
  occluders.push(counter); solid(-3.3, -0.95, 1.28, 9.06);
  roundBox(1.38, 0.12, 9.18, 0.05, palette.woodLight, -3.3, 1.04, -0.95);
  const slatGeometry = geo('slat', () => new THREE.BoxGeometry(0.035, 0.79, 0.055));
  const slats = new THREE.InstancedMesh(slatGeometry, palette.woodEdge, 70);
  for (let i = 0; i < 70; i++) { matrix.makeTranslation(-2.675, 0.48, -5.32 + i * 0.125); slats.setMatrixAt(i, matrix); }
  slats.receiveShadow = true; addInstances(slats, scene, 3);
  box(0.05, 0.07, 8.95, palette.brass, -2.63, 0.88, -0.95);
  box(0.7, 0.92, 9.15, palette.walnut, -5.04, 0.46, -0.95);
  solid(-5.04, -0.95, 0.78, 9.2);
  box(0.78, 0.07, 9.2, palette.woodLight, -5.04, 0.96, -0.95);
  const tileGeometry = geo('tiles', () => new THREE.BoxGeometry(0.025, 0.25, 0.32));
  const tiles = new THREE.InstancedMesh(tileGeometry, palette.tile, 5 * 28);
  for (let iy = 0; iy < 5; iy++) for (let iz = 0; iz < 28; iz++) {
    matrix.makeTranslation(-5.425, 1.13 + iy * 0.265, -5.43 + iz * 0.33); tiles.setMatrixAt(iy * 28 + iz, matrix);
  }
  tiles.receiveShadow = true; addInstances(tiles, scene, 2);
  for (const y of [2.15, 2.7]) {
    box(0.5, 0.075, 8.7, palette.oak, -5.16, y, -0.95);
    for (const z of [-4.4, -1.5, 1.5]) box(0.27, 0.3, 0.045, palette.brass, -5.23, y - 0.15, z);
  }

  function cup(x, y, z, parent = scene, colorMaterial = palette.ceramic, scale = 1) {
    const group = new THREE.Group(); group.position.set(x, y, z); group.scale.setScalar(scale); parent.add(group);
    cylinder(0.105, 0.075, 0.15, colorMaterial, 0, 0.095, 0, group, 18);
    group.userData.liquid = cylinder(0.091, 0.091, 0.006, palette.coffee, 0, 0.173, 0, group, 18);
    cylinder(0.16, 0.14, 0.018, palette.ceramic, 0, 0.01, 0, group, 20);
    const handle = mesh(geo('cup-handle', () => new THREE.TorusGeometry(0.052, 0.014, rendererType === 'svg' ? 3 : 6, rendererType === 'svg' ? 8 : 12)), colorMaterial, 0.11, 0.11, 0, group);
    handle.rotation.y = Math.PI / 2;
    return group;
  }
  function jar(x, y, z, parent = scene, contents = palette.coffee) {
    const group = new THREE.Group(); group.position.set(x, y, z); parent.add(group);
    cylinder(0.09, 0.09, 0.22, contents, 0, 0.11, 0, group);
    cylinder(0.1, 0.1, 0.045, palette.brass, 0, 0.24, 0, group);
    box(0.09, 0.075, 0.01, palette.ceramic, 0.055, 0.12, 0.07, group);
    return group;
  }
  for (let i = 0; i < 12; i++) {
    cup(-5.08, 2.19, -5 + i * 0.56, scene, i % 3 === 0 ? palette.terracotta : palette.ceramic, 0.8);
    if (i % 2 === 0) jar(-5.09, 2.74, -4.7 + i * 0.55, scene, i % 4 ? palette.cream : palette.coffee);
  }

  // Espresso station is front-facing toward the aisle, with real cups and steam.
  const coffeeMachine = new THREE.Group(); coffeeMachine.position.set(-3.43, 1.1, -2.1); coffeeMachine.rotation.y = Math.PI / 2; scene.add(coffeeMachine);
  const coffeeShell = roundBox(1.07, 0.62, 0.63, 0.08, palette.espresso, 0, 0.33, 0, coffeeMachine);
  box(0.94, 0.2, 0.035, palette.silver, 0, 0.44, 0.34, coffeeMachine);
  box(0.91, 0.045, 0.27, palette.silver, 0, 0.065, 0.39, coffeeMachine);
  const coffeeHeads = [];
  for (const x of [-0.25, 0.23]) {
    const head = new THREE.Group(); head.position.x = x; coffeeMachine.add(head);
    cylinder(0.055, 0.055, 0.16, palette.silver, 0, 0.27, 0.31, head);
    box(0.19, 0.04, 0.045, palette.dark, 0.075, 0.19, 0.38, head);
    sphere(0.024, palette.goldLight, 0, 0.47, 0.369, head);
    cup(0, 0.08, 0.43, head, palette.ceramic, 0.77);
    coffeeHeads.push(head);
  }
  for (let i = 0; i < 3; i++) cup(-0.28 + i * 0.27, 0.66, -0.07, coffeeMachine, palette.ceramic, 0.68);
  const grinder = new THREE.Group(); grinder.position.set(-3.35, 1.1, -3.0); scene.add(grinder);
  roundBox(0.32, 0.34, 0.36, 0.035, palette.dark, 0, 0.17, 0, grinder);
  cylinder(0.12, 0.08, 0.21, palette.coffee, 0, 0.44, 0, grinder);
  cylinder(0.14, 0.14, 0.025, palette.silver, 0, 0.56, 0, grinder);
  const extraGrinder = new THREE.Group(); extraGrinder.position.set(-5.02, 1.02, -2.1); scene.add(extraGrinder);
  roundBox(0.28, 0.51, 0.35, 0.035, palette.dark, 0, 0.26, 0, extraGrinder);
  cylinder(0.12, 0.07, 0.24, palette.coffee, 0, 0.64, 0, extraGrinder);
  cylinder(0.14, 0.14, 0.025, palette.silver, 0, 0.77, 0, extraGrinder);
  extraGrinder.visible = false;
  const coffeeSign = sign('COFFEE', 0.63, 0.17, -2.59, 1.06, -2.1, { bg: '#254c3e', border: false }); coffeeSign.rotation.y = Math.PI / 2;
  const coffeeRankSign = sign('中古・基本', 0.76, 0.17, -2.59, 0.76, -2.1, { border: false }); coffeeRankSign.rotation.y = Math.PI / 2;
  target('coffee', 'coffee', 'エスプレッソマシン', -2.62, 1.45, -2.1);

  // Toast / sandwich kitchen, a small glowing oven, and a display case.
  const oven = new THREE.Group(); oven.position.set(-3.45, 1.1, -4.4); oven.rotation.y = Math.PI / 2; scene.add(oven);
  const ovenShell = roundBox(0.82, 0.47, 0.6, 0.04, palette.cream, 0, 0.24, 0, oven);
  roundBox(0.6, 0.3, 0.02, 0.035, palette.dark, -0.065, 0.23, 0.317, oven);
  box(0.48, 0.02, 0.04, palette.brass, -0.065, 0.37, 0.35, oven);
  cylinder(0.038, 0.038, 0.025, palette.brass, 0.32, 0.3, 0.33, oven).rotation.x = Math.PI / 2;
  cylinder(0.038, 0.038, 0.025, palette.brass, 0.32, 0.14, 0.33, oven).rotation.x = Math.PI / 2;
  const ovenGlow = box(0.48, 0.14, 0.02, palette.goldLight, -0.065, 0.19, 0.335, oven); ovenGlow.visible = false;
  const ovenShelves = new THREE.Group(); oven.add(ovenShelves);
  for (const y of [0.15, 0.25, 0.34]) box(0.49, 0.015, 0.016, palette.silver, -0.065, y, 0.34, ovenShelves);
  const board = roundBox(0.63, 0.03, 0.44, 0.08, palette.walnut, -3.42, 1.13, -3.65); board.rotation.y = 0.12;
  for (let i = 0; i < 3; i++) sphere(0.1, palette.bread, -3.5 + 0.11 * i, 1.2, -3.65, scene, [1, 0.55, 0.7]);
  target('kitchen', 'kitchen', 'キッチン', -2.62, 1.33, -4.4);
  const kitchenSign = sign('KITCHEN', 0.63, 0.17, -2.59, 1.06, -4.4, { border: false }); kitchenSign.rotation.y = Math.PI / 2;
  const kitchenRankSign = sign('中古・基本', 0.76, 0.17, -2.59, 0.76, -4.4, { border: false }); kitchenRankSign.rotation.y = Math.PI / 2;

  const display = new THREE.Group(); display.position.set(-3.35, 1.1, -0.85); scene.add(display);
  roundBox(1, 0.055, 0.72, 0.045, palette.walnut, 0, 0.025, 0, display);
  box(1, 0.45, 0.015, glass, 0, 0.27, 0.35, display);
  box(1, 0.015, 0.72, glass, 0, 0.49, 0, display);
  for (const xx of [-0.48, 0.48]) box(0.015, 0.45, 0.72, glass, xx, 0.27, 0, display);
  for (const xx of [-0.28, 0.03, 0.3]) {
    cylinder(0.13, 0.13, 0.02, palette.ceramic, xx, 0.067, 0, display);
    sphere(0.1, palette.crust, xx, 0.14, 0, display, [1.15, 0.6, 0.8]);
    sphere(0.058, palette.bread, xx - 0.025, 0.18, 0.008, display, [1.4, 0.6, 0.8]);
  }

  // Checkout terminal, receipt roll, bell and a small countertop storage jar.
  const till = new THREE.Group(); till.position.set(-3.22, 1.1, 0.5); till.rotation.y = Math.PI / 2; scene.add(till);
  roundBox(0.58, 0.06, 0.44, 0.04, palette.dark, 0, 0.03, 0, till);
  box(0.06, 0.23, 0.05, palette.brass, 0, 0.17, -0.06, till);
  const terminal = roundBox(0.54, 0.34, 0.03, 0.03, palette.dark, 0, 0.38, -0.035, till); terminal.rotation.x = -0.2;
  const terminalSign = sign([{ text: 'KOMOREBI', size: 95, serif: true }, { text: 'ご来店ありがとうございます', size: 30 }], 0.48, 0.27, 0, 0.39, -0.012, { parent: till, bg: '#324d40', border: false }); terminalSign.rotation.x = -0.2;
  cylinder(0.07, 0.09, 0.065, palette.brass, -2.98, 1.14, 0.95);
  sphere(0.034, palette.brass, -2.98, 1.19, 0.95, scene, [1, 0.4, 1]);
  jar(-3.4, 1.1, 1.1, scene, palette.woodLight);
  target('register', 'register', 'レジ・お会計', -2.62, 1.32, 0.3);
  const registerSign = sign('CHECKOUT', 0.63, 0.17, -2.59, 1.06, 0.3, { border: false }); registerSign.rotation.y = Math.PI / 2;

  // Recessed sink and brass tap, with clean crockery at the drying area.
  box(0.86, 0.04, 1.3, palette.silver, -3.45, 1.115, 2.5);
  for (const z of [2.19, 2.81]) roundBox(0.7, 0.025, 0.53, 0.07, palette.dark, -3.45, 1.14, z);
  cylinder(0.025, 0.025, 0.36, palette.brass, -3.78, 1.32, 2.5);
  const tap = cylinder(0.025, 0.025, 0.26, palette.brass, -3.66, 1.49, 2.5); tap.rotation.z = Math.PI / 2;
  for (let i = 0; i < 4; i++) cylinder(0.19, 0.17, 0.026, palette.ceramic, -3.3, 1.13 + i * 0.025, 3.15);
  target('sink', 'sink', 'シンク・片付け', -2.62, 1.25, 2.5);
  const dishwasher = new THREE.Group(); dishwasher.position.set(-2.605, 0, 2.5); dishwasher.rotation.y = Math.PI / 2; scene.add(dishwasher);
  roundBox(0.72, 0.68, 0.045, 0.025, palette.silver, 0, 0.48, 0, dishwasher);
  box(0.6, 0.07, 0.02, palette.dark, 0, 0.77, 0.027, dishwasher);
  box(0.44, 0.035, 0.05, palette.dark, 0, 0.61, 0.045, dishwasher);
  sphere(0.016, palette.goldLight, 0.22, 0.77, 0.045, dishwasher);
  const washingRankSign = sign('手洗い', 0.85, 0.17, -2.59, 1.06, 2.5, { border: false }); washingRankSign.rotation.y = Math.PI / 2;

  // Under-counter refrigeration replaces the timber facade only where fitted.
  const coldUnits = [];
  for (const z of [-0.9, 1.25]) {
    const unit = new THREE.Group(); unit.position.set(-2.6, 0, z); unit.rotation.y = Math.PI / 2; scene.add(unit);
    roundBox(1.08, 0.73, 0.045, 0.02, palette.silver, 0, 0.45, 0, unit);
    for (const x of [-0.27, 0.27]) {
      box(0.51, 0.63, 0.015, palette.ceramic, x, 0.45, 0.03, unit);
      box(0.025, 0.25, 0.04, palette.dark, x + 0.18, 0.5, 0.052, unit);
    }
    box(0.2, 0.05, 0.02, palette.dark, -0.3, 0.79, 0.04, unit);
    coldUnits.push(unit);
  }
  const coldRankSign = sign('冷蔵 243L', 0.85, 0.15, -2.57, 0.94, -0.9, { border: false }); coldRankSign.rotation.y = Math.PI / 2;

  function syncEquipment() {
    const equipment = state?.shop?.equipment || {};
    const tier = category => ['basic', 'standard', 'premium'].includes(equipment[category]) ? equipment[category] : 'basic';
    const ids = ['coffee', 'kitchen', 'refrigeration', 'washing'].map(tier);
    const key = ids.join('|');
    if (key === lastEquipmentKey) return;
    lastEquipmentKey = key;
    const [coffeeTier, kitchenTier, coldTier, washingTier] = ids;
    const names = { basic: '中古・基本', standard: '新品標準', premium: '上位設備' };
    coffeeMachine.scale.set(coffeeTier === 'premium' ? 1.12 : 0.8, coffeeTier === 'basic' ? 0.86 : 1, 1);
    coffeeShell.material = coffeeTier === 'basic' ? palette.silver : coffeeTier === 'premium' ? palette.black : palette.espresso;
    coffeeHeads[0].position.x = coffeeTier === 'premium' ? -0.25 : 0;
    coffeeHeads[1].visible = coffeeTier === 'premium';
    extraGrinder.visible = coffeeTier === 'premium';
    grinder.scale.setScalar(coffeeTier === 'basic' ? 0.87 : 1);
    coffeeRankSign.userData.setLines(`${names[coffeeTier]} · ${coffeeTier === 'premium' ? '2' : '1'}グループ`);
    oven.scale.setScalar(kitchenTier === 'premium' ? 1.15 : kitchenTier === 'standard' ? 1.04 : 0.9);
    ovenShell.material = kitchenTier === 'basic' ? palette.cream : palette.silver;
    ovenShelves.visible = kitchenTier !== 'basic';
    kitchenRankSign.userData.setLines(names[kitchenTier]);
    coldUnits[0].scale.x = coldTier === 'basic' ? 0.85 : 1;
    coldUnits[1].visible = coldTier === 'premium';
    coldRankSign.userData.setLines(`${names[coldTier]} · 冷蔵${coldTier === 'premium' ? '2台' : '1台'}`);
    dishwasher.visible = washingTier !== 'basic';
    washingRankSign.userData.setLines(washingTier === 'basic' ? '二槽シンク · 手洗い' : `${names[washingTier]} · 食洗機`);
    renderDirty = true;
  }

  // Pantry shelving at the entrance end; physical inventory can be checked here.
  const pantry = new THREE.Group(); pantry.position.set(-4.25, 0, 4.95); scene.add(pantry);
  roundBox(1.7, 2.5, 0.62, 0.04, palette.forest, 0, 1.25, 0, pantry);
  for (const yy of [0.4, 1.05, 1.7, 2.35]) {
    box(1.58, 0.07, 0.7, palette.oak, 0, yy, 0.05, pantry);
    for (const xx of [-0.52, 0, 0.52]) {
      if (yy < 1.1) {
        roundBox(0.4, 0.47, 0.42, 0.025, palette.woodLight, xx, yy + 0.27, 0.08, pantry);
        box(0.18, 0.13, 0.01, palette.ceramic, xx, yy + 0.28, 0.296, pantry);
      } else jar(xx, yy + 0.05, 0.07, pantry, xx < 0 ? palette.coffee : palette.cream);
    }
  }
  sign('PANTRY', 1.1, 0.23, -4.25, 2.68, 5.28, { border: false });
  solid(-4.25, 4.95, 1.8, 0.72);
  target('storage', 'storage', '在庫棚・経営ノート', -4.25, 1.45, 5.35);

  function plant(x, y, z, size = 1, parent = scene) {
    const group = new THREE.Group(); group.position.set(x, y, z); group.scale.setScalar(size); parent.add(group);
    cylinder(0.23, 0.17, 0.38, palette.terracotta, 0, 0.19, 0, group);
    cylinder(0.22, 0.22, 0.02, palette.soil, 0, 0.383, 0, group);
    const leaves = new THREE.InstancedMesh(geo('leaf', () => new THREE.SphereGeometry(1, rendererType === 'svg' ? 6 : 7, rendererType === 'svg' ? 4 : 5)), palette.leaves, 13);
    const transform = new THREE.Object3D();
    for (let i = 0; i < 13; i++) {
      const theta = i * 2.399;
      const r = 0.12 + (i % 3) * 0.06;
      transform.position.set(Math.sin(theta) * r, 0.53 + (i % 5) * 0.11, Math.cos(theta) * r);
      transform.scale.set(0.09, 0.3, 0.05); transform.rotation.set(Math.sin(theta) * 0.6, theta, Math.cos(theta) * 0.7); transform.updateMatrix();
      leaves.setMatrixAt(i, transform.matrix);
    }
    leaves.castShadow = true; addInstances(leaves, group, 5);
    return group;
  }
  plant(4.85, 0, -5.7, 1.6); plant(4.8, 0, 5.2, 1.9);
  plant(-4.95, 2.74, 2.5, 0.64); plant(-4.95, 2.74, -2.6, 0.58);

  // Table furniture and its collision bounds are switched together when a shop
  // opens or expands. A smaller shop has a clearly separated, unused section.
  function chair(x, z, rotation, parent, tableId) {
    const group = new THREE.Group(); group.position.set(x, 0, z); group.rotation.y = rotation; parent.add(group);
    group.name = `chair-${tableId}`;
    roundBox(0.55, 0.1, 0.55, 0.12, palette.terracotta, 0, 0.45, 0, group);
    roundBox(0.57, 0.43, 0.07, 0.12, palette.terracotta, 0, 0.74, -0.25, group).rotation.x = -0.08;
    for (const xx of [-0.2, 0.2]) for (const zz of [-0.2, 0.2]) cylinder(0.025, 0.035, 0.44, palette.walnut, xx, 0.22, zz, group, 8);
    solid(x, z, 0.49, 0.49, tableId);
  }
  const statusColors = { waiting: '#e7b75e', ordered: '#90b79b', eating: '#e4cf9f', paying: '#9dc7b4', arriving: '#e6dbc2', leaving: '#e6dbc2', dirty: '#cc906f' };
  const markerMaterials = {};
  for (const [status, fill] of Object.entries(statusColors)) {
    const texture = textureCanvas(96, 96, (ctx) => {
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(48, 48, 39, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(48, 48, 34, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#234338'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = 'bold 45px sans-serif';
      ctx.fillText({ waiting: '···', ordered: '☕', eating: '✓', paying: '¥', arriving: '···', leaving: '✓', dirty: '↻' }[status], 48, 50);
    });
    const material = new THREE.SpriteMaterial({ map: texture, color: rendererType === 'svg' ? fill : '#ffffff', transparent: true, depthTest: true, toneMapped: false });
    materials.add(material); markerMaterials[status] = material;
  }
  for (const table of WORLD_LAYOUT.tables) {
    const { id, x, z } = table;
    const furniture = new THREE.Group(); furniture.name = `dining-table-${id}`; scene.add(furniture);
    furniture.visible = activeTableIds.has(id);
    roundBox(1.5, 0.065, 0.86, 0.09, palette.woodLight, x, 0.79, z, furniture);
    roundBox(1.44, 0.04, 0.8, 0.06, palette.woodEdge, x, 0.744, z, furniture);
    for (const xx of [-0.6, 0.6]) for (const zz of [-0.29, 0.29]) cylinder(0.035, 0.045, 0.72, palette.dark, x + xx, 0.38, z + zz, furniture, 8);
    shadow(x, z, 0.86, 0.59, furniture);
    for (const offset of seatOffsets) chair(x + offset.x, z + offset.z, offset.rotation, furniture, id);
    solid(x, z, 1.5, 0.86, id);
    plant(x, 0.825, z, 0.24, furniture);
    const number = sign(`${String(id).padStart(2, '0')}`, 0.13, 0.15, x - 0.15, 0.9, z, { parent: furniture, bg: '#f3e8d2', fg: '#32533f', border: false }); number.rotation.x = -0.14;
    const settings = seatOffsets.map(offset => {
      const setting = new THREE.Group(); setting.position.set(x + offset.x, 0.83, z + Math.sign(offset.z) * 0.25); furniture.add(setting); setting.visible = false;
      cylinder(0.15, 0.13, 0.02, palette.ceramic, 0, 0, 0, setting, 16);
      cup(0.16, 0.005, -Math.sign(offset.z) * 0.08, setting, palette.ceramic, 0.56);
      return setting;
    });
    const crumbs = new THREE.Group(); crumbs.position.set(x, 0.85, z); furniture.add(crumbs); crumbs.visible = false;
    for (let i = 0; i < 5; i++) box(0.02 + i * 0.003, 0.012, 0.018, palette.crust, Math.sin(i * 4.4) * 0.2, 0, Math.cos(i * 2.7) * 0.18, crumbs);
    const marker = new THREE.Sprite(markerMaterials.waiting); marker.position.set(x, 1.73, z - 0.65); marker.scale.set(0.3, 0.3, 1); marker.visible = false; furniture.add(marker);
    tableVisuals.set(id, { furniture, settings, crumbs, marker, lastQuantity: 1 });
    target(`table-${id}`, 'table', `テーブル ${id} · 4席`, x, 1.05, z, id);
  }

  // The entry and the central service aisle remain available in every size.
  // Dividers enclose only future seating, so customers never cross locked space.
  function dividerPanel(parent, x1, z1, x2, z2) {
    const length = Math.hypot(x2 - x1, z2 - z1);
    const panel = new THREE.Group(); panel.position.set((x1 + x2) / 2, 0, (z1 + z2) / 2);
    panel.rotation.y = -Math.atan2(z2 - z1, x2 - x1); parent.add(panel);
    box(length, 0.84, 0.08, palette.forest, 0, 0.46, 0, panel);
    box(length + 0.06, 0.07, 0.13, palette.woodLight, 0, 0.92, 0, panel);
    box(length + 0.06, 0.06, 0.1, palette.woodEdge, 0, 1.65, 0, panel);
    const posts = Math.max(1, Math.round(length / 0.54));
    for (let i = 0; i <= posts; i++) box(0.045, 1.64, 0.06, palette.woodEdge, -length / 2 + i * length / posts, 0.82, 0, panel);
  }
  for (const sizeId of ['small', 'medium']) {
    const divider = new THREE.Group(); divider.name = `expansion-divider-${sizeId}`; scene.add(divider); divider.visible = false;
    dividerPanel(divider, 0.05, 2.25, 5.38, 2.25);
    dividerPanel(divider, 0.05, 2.25, 0.05, 5.02);
    dividerPanel(divider, 0.05, 5.02, 5.38, 5.02);
    if (sizeId === 'small') dividerPanel(divider, 2.94, -6.36, 2.94, 2.25);
    sign([{ text: 'ROOM TO GROW', size: 84, y: 0.33 }, { text: '増床で客席を追加', size: 56, y: 0.7 }], 1.28, 0.4, 2.7, 1.26, 5.07, { parent: divider, bg: '#f3e8d2', fg: '#32533f' });
    expansionDividers.set(sizeId, divider);
  }

  function inExpansionSection(x, z) {
    if (activeSizeId === 'large') return false;
    const frontSection = x > -0.21 && z > 1.99 && z < 5.28;
    const windowSection = activeSizeId === 'small' && x > 2.68 && z < 2.51;
    return frontSection || windowSection;
  }

  function syncShopLayout() {
    const sizeId = SHOP_SIZES[state?.shop?.sizeId] ? state.shop.sizeId : 'small';
    if (sizeId === activeSizeId) return;
    activeSizeId = sizeId;
    activeTableIds = new Set(SHOP_SIZES[sizeId].tableIds);
    scene.userData.shopSizeId = sizeId;
    scene.userData.seats = activeTableIds.size * seatOffsets.length;
    for (const [id, visual] of tableVisuals) visual.furniture.visible = activeTableIds.has(id);
    for (const [id, divider] of expansionDividers) divider.visible = id === sizeId;
    navigationGraph = null;
    for (const model of customers.values()) model.routeKey = '';
    for (const model of staffModels) model.routeKey = '';
    // Starting over or importing a smaller shop must not trap the player inside
    // its closed section or inside a table that has just become active.
    if (!canOccupy(player.x, player.z)) Object.assign(player, WORLD_LAYOUT.start);
    renderDirty = true;
  }

  // Wall branding, handmade menu, pendant lights and small pictures.
  sign([{ text: 'KOMOREBI', serif: true, size: 140, y: 0.41 }, { text: 'a little coffee, a little happiness.', size: 28, y: 0.76 }], 3.1, 1.18, 0.2, 2.5, -6.42, { bg: '#e7e2d4', fg: '#244c3c', border: false });
  roundBox(1.55, 1.65, 0.08, 0.025, palette.walnut, -3.9, 2.55, -6.38);
  const menuNames = { coffee: 'Coffee', latte: 'Café latte', matcha: 'Matcha', toast: 'Toast', sandwich: 'Sandwich', cake: 'Today’s cake' };
  const menuBoard = sign([
    { text: 'KOMOREBI MENU', serif: true, size: 66, y: 0.15 },
    ...MENU.filter(item=>item.initiallyUnlocked).slice(0,6).map((item, index) => ({ text: `${menuNames[item.id] || item.name}     ¥${item.basePrice ?? item.price}`, size: 40, y: 0.33 + index * 0.11 })),
  ], 1.4, 1.5, -3.9, 2.55, -6.325, { border: false });
  function setMenuCatalog(catalog) {
    if (!Array.isArray(catalog)) return;
    const nextKey = catalog.map(item=>`${item.id}:${item.name}:${item.craftProfile}:${item.type}`).join('|');
    if (nextKey === catalogKey) return;
    catalogKey = nextKey; menuCatalog = catalog;
    menuDefinitions = new Map(catalog.map(item=>[item.id,item]));
    lastMenuKey = ''; lastHand = ''; renderDirty = true;
  }
  function syncMenuBoard() {
    const key = menuCatalog.map(item => `${item.id}:${state?.menu?.[item.id]?.price}:${state?.menu?.[item.id]?.enabled}:${state?.menu?.[item.id]?.unlocked}`).join('|');
    if (key === lastMenuKey) return;
    lastMenuKey = key;
    const available = menuCatalog.filter(item => state?.menu?.[item.id]?.unlocked === true && state?.menu?.[item.id]?.enabled === true);
    const displayed = available.slice(0, available.length > 6 ? 5 : 6);
    menuBoard.userData.setLines([
      { text: 'KOMOREBI MENU', serif: true, size: 66, y: 0.15 },
      ...displayed.map((item, index) => ({ text: `${Array.from(menuNames[item.id] || item.name).slice(0,13).join('')}     ¥${Math.round(state?.menu?.[item.id]?.price ?? item.basePrice ?? item.price ?? 0).toLocaleString('ja-JP')}`, size: 38, y: 0.33 + index * 0.11 })),
      ...(available.length > 6 ? [{ text: `ほか ${available.length - displayed.length} 品・セット`, size: 34, y: 0.88 }] : []),
      ...(available.length ? [] : [{ text: 'メニュー準備中', size: 52, y: 0.55 }]),
    ]);
    renderDirty = true;
  }

  for (const [x, z] of [[0.8, -3.6], [3.6, 0.3], [-2, -1.8]]) {
    cylinder(0.012, 0.012, 0.75, palette.dark, x, 3.45, z, scene, 8);
    cylinder(0.13, 0.34, 0.24, palette.terracotta, x, 2.96, z, scene, 24);
    cylinder(0.3, 0.3, 0.02, palette.goldLight, x, 2.835, z, scene, 24);
    const light = new THREE.PointLight('#ffd79f', rendererType === 'svg' ? 0.15 : 2.1, 6, 2); light.position.set(x, 2.7, z); scene.add(light); lights.push(light);
  }
  roundBox(1.1, 1.45, 0.07, 0.02, palette.walnut, 3.55, 2.4, -6.38);
  const art = textureCanvas(400, 520, (ctx, w, h) => {
    ctx.fillStyle = '#eadfc6'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#a96a4b'; ctx.beginPath(); ctx.arc(225, 195, 105, Math.PI, 0); ctx.lineTo(330, 400); ctx.lineTo(120, 400); ctx.fill();
    ctx.fillStyle = '#3e6045'; ctx.beginPath(); ctx.ellipse(120, 300, 100, 40, -0.8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#d1b16e'; ctx.beginPath(); ctx.arc(282, 132, 46, 0, Math.PI * 2); ctx.fill();
  });
  const artMaterial = new THREE.MeshBasicMaterial({ map: art }); materials.add(artMaterial);
  mesh(geo('art', () => new THREE.PlaneGeometry(0.98, 1.31)), artMaterial, 3.55, 2.4, -6.33);
  const doorFrame = new THREE.Group(); doorFrame.position.set(3.5, 0, 6.46); scene.add(doorFrame);
  for (const x of [-1.05, 1.05]) box(0.12, 3.1, 0.14, palette.dark, x, 1.55, 0, doorFrame);
  box(2.15, 0.12, 0.14, palette.dark, 0, 3.05, 0, doorFrame);
  box(2, 2.98, 0.035, glass, 0, 1.5, 0, doorFrame);
  box(0.07, 2.95, 0.12, palette.dark, 0.1, 1.5, 0, doorFrame);
  box(0.035, 0.42, 0.1, palette.brass, 0.31, 1.2, -0.08, doorFrame);
  const doorSign = sign([{ text: 'OPEN', serif: true, size: 110 }, { text: '09:00 — 18:00', size: 38 }], 0.65, 0.46, 3, 1.9, 6.36, { bg: '#f0e6cf', fg: '#294c3e' }); doorSign.rotation.y = Math.PI;
  target('door', 'door', '入口・営業の準備', 3.8, 1.55, 6.15);
  box(1.65, 0.016, 0.85, palette.forest, 3.5, 0.01, 5.8);

  // Animated coffee steam uses a single shared sprite texture.
  const steamTexture = textureCanvas(64, 64, (ctx) => {
    const gradient = ctx.createRadialGradient(32, 32, 1, 32, 32, 31);
    gradient.addColorStop(0, 'rgba(255,248,230,.5)'); gradient.addColorStop(1, 'rgba(255,248,230,0)');
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, 64, 64);
  });
  const steam = [];
  for (let i = 0; i < 5; i++) {
    const material = new THREE.SpriteMaterial({ map: steamTexture, transparent: true, opacity: 0.4, depthWrite: false }); materials.add(material);
    const particle = new THREE.Sprite(material); particle.visible = false; particle.scale.set(0.18, 0.24, 1); scene.add(particle); steam.push(particle);
  }

  function person(id) {
    const hash = String(id).split('').reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 17);
    const shirt = mat(['#bc7d5c', '#8a9f8b', '#d4ba81', '#637e87', '#8f7484', '#b5b6a1'][hash % 6]);
    const skin = mat(['#e8bd93', '#c89068', '#ad7857', '#f1ccb0'][hash % 4]);
    const hair = mat(['#473b2d', '#3b3027', '#7b5a3e', '#a3835c'][hash % 4]);
    const pants = mat(hash % 2 ? '#3f4e4c' : '#675b50');
    const root = new THREE.Group(); scene.add(root); root.position.set(3.5, 0, 5.8);
    const body = new THREE.Group(); root.add(body);
    sphere(0.24, shirt, 0, 1.05, 0, body, [1, 1.3, 0.65]);
    cylinder(0.072, 0.075, 0.13, skin, 0, 1.34, 0, body, 12);
    const head = sphere(0.17, skin, 0, 1.53, 0.005, body, [0.88, 1.12, 0.87]);
    sphere(0.177, hair, 0, 1.6, -0.025, body, [0.94, 0.82, 0.92]);
    if (hash % 3 === 0) sphere(0.14, hair, 0, 1.47, -0.1, body, [1.04, 1.3, 0.6]);
    for (const xx of [-0.052, 0.052]) sphere(0.012, palette.dark, xx, 1.54, 0.145, body);
    sphere(0.025, skin, 0, 1.5, 0.152, body, [0.7, 1, 0.8]);
    const armL = new THREE.Group(); armL.position.set(-0.23, 1.22, 0); body.add(armL);
    const armR = new THREE.Group(); armR.position.set(0.23, 1.22, 0); body.add(armR);
    for (const arm of [armL, armR]) {
      cylinder(0.067, 0.055, 0.31, shirt, 0, -0.12, 0, arm, 10);
      cylinder(0.048, 0.038, 0.25, skin, 0, -0.37, 0, arm, 10);
      sphere(0.05, skin, 0, -0.51, 0, arm, [0.8, 1, 0.85]);
    }
    const legL = new THREE.Group(); legL.position.set(-0.1, 0.85, 0); body.add(legL);
    const legR = new THREE.Group(); legR.position.set(0.1, 0.85, 0); body.add(legR);
    for (const leg of [legL, legR]) {
      cylinder(0.081, 0.065, 0.39, pants, 0, -0.19, 0, leg, 10);
      const shin = new THREE.Group(); shin.position.set(0, -0.4, 0); leg.add(shin);
      cylinder(0.061, 0.045, 0.37, pants, 0, -0.17, 0, shin, 10);
      sphere(0.075, palette.dark, 0, -0.35, 0.04, shin, [0.8, 0.6, 1.45]);
      leg.userData.shin = shin;
    }
    return { root, body, head, armL, armR, legL, legR, phase: hash % 10, materials: [shirt, skin, hair, pants] };
  }

  let navigationGraph = null;
  function clearWalkSegment(from, to) {
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 0.12));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (!canOccupy(from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t)) return false;
    }
    return true;
  }
  function walkPath(from, to) {
    if (clearWalkSegment(from, to)) return [{ ...to }];
    if (navigationGraph?.sizeId !== activeSizeId) {
      const nodes = [];
      for (const x of [-4.32, -1.85, -0.45, 2.32, 4.98]) {
        for (const z of [-5.7, -5.1, -1.65, 1.85, 4, 5.5]) if (canOccupy(x, z)) nodes.push({ x, z });
      }
      const edges = nodes.map(() => []);
      for (let a = 0; a < nodes.length; a++) for (let b = a + 1; b < nodes.length; b++) {
        if (!clearWalkSegment(nodes[a], nodes[b])) continue;
        const cost = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z);
        edges[a].push({ next: b, cost }); edges[b].push({ next: a, cost });
      }
      navigationGraph = { sizeId: activeSizeId, nodes, edges };
    }
    const nodes = [{ ...from }, { ...to }, ...navigationGraph.nodes];
    const edges = [[], [], ...navigationGraph.edges.map(list => list.map(edge => ({ next: edge.next + 2, cost: edge.cost })))];
    for (let endpoint = 0; endpoint < 2; endpoint++) for (let next = 2; next < nodes.length; next++) {
      if (!clearWalkSegment(nodes[endpoint], nodes[next])) continue;
      const cost = Math.hypot(nodes[endpoint].x - nodes[next].x, nodes[endpoint].z - nodes[next].z);
      edges[endpoint].push({ next, cost }); edges[next].push({ next: endpoint, cost });
    }
    const distances = nodes.map(() => Infinity); distances[0] = 0;
    const previous = nodes.map(() => -1); const visited = new Set();
    for (let i = 0; i < nodes.length; i++) {
      let current = -1;
      for (let n = 0; n < nodes.length; n++) if (!visited.has(n) && (current < 0 || distances[n] < distances[current])) current = n;
      if (current < 0 || !Number.isFinite(distances[current]) || current === 1) break;
      visited.add(current);
      for (const edge of edges[current]) {
        const distance = distances[current] + edge.cost;
        if (distance < distances[edge.next]) { distances[edge.next] = distance; previous[edge.next] = current; }
      }
    }
    if (!Number.isFinite(distances[1])) return [];
    const path = [];
    for (let node = 1; node !== 0 && node >= 0; node = previous[node]) path.unshift(nodes[node]);
    return path;
  }
  function setWalkingRoute(model, destination, seat = null) {
    const origin = { x: model.root.position.x, z: model.root.position.z };
    const points = [];
    if (model.seated && model.seatGate) { points.push(model.seatGate); Object.assign(origin, model.seatGate); }
    const goal = seat ? seat.gate : destination;
    const path = walkPath(origin, goal);
    model.route = [...points, ...path];
    if (seat && path.length) model.route.push(destination);
    model.seatGate = seat?.gate || null;
    model.seatRotation = seat?.rotation || 0;
    model.seated = false;
  }
  function advancePerson(model, dt, speed = 1.55) {
    while (model.route?.length > 1 && Math.hypot(model.route[0].x - model.root.position.x, model.route[0].z - model.root.position.z) < 0.06) model.route.shift();
    const waypoint = model.route?.[0];
    if (!waypoint) return false;
    const dx = waypoint.x - model.root.position.x; const dz = waypoint.z - model.root.position.z;
    const distance = Math.hypot(dx, dz);
    if (distance <= 0.035) return false;
    const step = Math.min(distance, dt * speed);
    model.root.position.x += dx / distance * step; model.root.position.z += dz / distance * step;
    model.root.rotation.y = Math.atan2(dx, dz);
    return dt > 0;
  }

  // Every hired person has an independent model, route and shift badge.
  function employee(role, index) {
    const model = person(`staff-${role}-${index}`);
    model.root.name = `employee-${role}-${index + 1}`;
    model.role = role; model.index = index;
    model.materials[0].color.set(role === 'hall' ? '#e4d7b8' : '#f0e9d8');
    model.materials[3].color.set('#314c42');
    roundBox(0.36, 0.49, 0.027, 0.025, palette.forest, 0, 0.97, 0.16, model.body);
    box(0.32, 0.035, 0.04, palette.brass, 0, 0.87, 0.18, model.body);
    for (const x of [-0.12, 0.12]) box(0.038, 0.24, 0.035, palette.forest, x, 1.24, 0.12, model.body);
    if (role === 'kitchen') {
      cylinder(0.18, 0.16, 0.1, palette.ceramic, 0, 1.71, -0.01, model.body, 12);
      sphere(0.17, palette.ceramic, 0, 1.77, -0.01, model.body, [1.1, 0.48, 0.95]);
    }
    model.badge = sign(`${role === 'hall' ? 'ホール' : 'キッチン'} ${index + 1}`, 0.8, 0.2, 0, 1.99, 0, { parent: model.root, bg: '#264d3f', fg: '#f3e8d2', border: false });
    model.home = role === 'hall' ? { x: -1.85 + index * 0.8, z: 4.15 } : { x: -4.32, z: index ? -4.9 : -3.25 };
    model.root.position.set(model.home.x, 0, model.home.z);
    model.root.rotation.y = Math.PI / 2;
    model.root.visible = false;
    model.route = [];
    return model;
  }
  const staffModels = ['hall', 'kitchen'].flatMap(role => [employee(role, 0), employee(role, 1)]);

  function updateEmployees(dt) {
    const trading = ['open', 'closing'].includes(state?.phase);
    let animating = false;
    for (const model of staffModels) {
      const { role, index } = model;
      const hired = index < Math.min(2, Number(state?.staff?.hired?.[role]) || 0);
      const hours = Number(state?.staff?.shiftHours?.[role] ?? state?.staff?.hours?.[role]) || 4;
      const onShift = trading && index < (Number(state?.staff?.shift?.[role]) || 0) && state.minute < 540 + hours * 60;
      const visible = hired && (!trading || onShift);
      if (model.root.visible !== visible) {
        model.root.visible = visible; renderDirty = true;
        if (visible) { model.root.position.set(model.home.x, 0, model.home.z); model.routeKey = ''; }
      }
      if (!visible) { model.routeKey = ''; model.route = []; continue; }
      if (model.onShift !== onShift) {
        model.onShift = onShift;
        model.badge.userData.setLines(`${role === 'hall' ? 'ホール' : 'キッチン'} ${index + 1}${onShift ? '' : ' · 待機'}`);
      }
      let moving = false;
      let working = false;
      const actions = state?.staff?.lastActions?.[role] || (role === 'hall' && state?.staff?.lastAction ? [state.staff.lastAction] : []);
      const action = onShift ? actions.filter(item => Number(item.staffIndex || 0) === index).reduce((latest, item) => !latest || item.at > latest.at ? item : latest, null) : null;
      const recent = action && Number.isFinite(action.at) && state.elapsed - action.at < 12;
      if (role === 'hall') {
        const table = recent ? WORLD_LAYOUT.tables.find(t => t.id === Number(action.tableId) && activeTableIds.has(t.id)) : null;
        const destination = recent && action.kind === 'checkout'
          ? { x: -2.04, z: -0.45 + index * 0.6 }
          : table ? { x: table.x - 1.08, z: table.z + (index ? 0.08 : -0.08) } : model.home;
        const routeKey = recent ? `${action.kind}:${action.tableId}:${action.at}` : 'home';
        if (routeKey !== model.routeKey) { model.routeKey = routeKey; setWalkingRoute(model, destination); }
        moving = advancePerson(model, dt, 1.8);
        working = Boolean(recent && !moving && Math.hypot(model.root.position.x - destination.x, model.root.position.z - destination.z) < 0.12);
        if (working) model.root.rotation.y = action.kind === 'checkout' ? -Math.PI / 2 : Math.PI / 2;
      } else {
        const stations = ['coffee', 'kitchen'].filter(station => state?.jobs?.[station] && !state.jobs[station].ready);
        const assigned = onShift ? (stations[index] || (index === 0 ? stations[0] : null)) : null;
        const station = assigned || (recent ? action.station : null);
        const destination = station && WORLD_LAYOUT.stations[station] ? { x: -4.32, z: WORLD_LAYOUT.stations[station].z + (index === 1 && stations.length < 2 ? 0.62 : 0) } : model.home;
        const routeKey = station ? `${station}:${destination.z}` : 'home';
        if (routeKey !== model.routeKey) { model.routeKey = routeKey; setWalkingRoute(model, destination); }
        moving = advancePerson(model, dt, 1.65);
        working = Boolean(onShift && (assigned || recent) && !moving && Math.hypot(model.root.position.x - destination.x, model.root.position.z - destination.z) < 0.12);
        if (!moving) model.root.rotation.y = Math.PI / 2;
      }
      const walk = moving ? Math.sin(elapsed * 8 + model.phase) * 0.3 : 0;
      model.legL.rotation.x = walk; model.legR.rotation.x = -walk;
      model.armL.rotation.x = working ? -1.35 + Math.sin(elapsed * 5) * 0.1 : -walk;
      model.armR.rotation.x = working ? -1.35 - Math.sin(elapsed * 5) * 0.13 : walk;
      model.body.rotation.z = working ? Math.sin(elapsed * 3) * 0.015 : 0;
      model.badge.rotation.y = Math.atan2(camera.position.x - model.root.position.x, camera.position.z - model.root.position.z) - model.root.rotation.y;
      animating ||= dt > 0 && (moving || working);
    }
    return animating;
  }

  const carried = new THREE.Group(); carried.position.set(0.27, -0.5, -0.69); camera.add(carried); carried.visible = false;
  const tray = roundBox(0.63, 0.025, 0.39, 0.07, palette.walnut, 0, 0, 0, carried);
  tray.rotation.x = 0.04;
  const handSkin = mat('#d6ab83');
  sphere(0.085, handSkin, -0.25, -0.07, 0.12, carried, [0.7, 0.45, 1.1]);
  sphere(0.085, handSkin, 0.25, -0.07, 0.12, carried, [0.7, 0.45, 1.1]);
  const heldCup = cup(-0.02, 0.017, -0.02, carried, palette.ceramic, 1);
  const latteArt = new THREE.Group(); latteArt.position.y = 0.178; heldCup.add(latteArt); latteArt.visible = false;
  for (let i = 0; i < 5; i++) {
    const leaf = sphere(0.028, palette.cream, 0, 0, -0.04 + i * 0.018, latteArt, [1.4 - i * 0.18, 0.035, 0.4]);
    leaf.rotation.y = (i % 2 ? 1 : -1) * 0.2;
  }
  const heldFood = new THREE.Group(); carried.add(heldFood); heldFood.visible = false;
  cylinder(0.2, 0.17, 0.016, palette.ceramic, 0, 0.03, 0, heldFood, 24);
  const toastFood = new THREE.Group(); heldFood.add(toastFood);
  roundBox(0.23, 0.06, 0.2, 0.03, palette.crust, 0, 0.065, 0, toastFood);
  roundBox(0.21, 0.035, 0.18, 0.03, palette.bread, 0, 0.1, 0, toastFood);
  box(0.07, 0.016, 0.06, palette.cream, 0.015, 0.13, 0.005, toastFood);
  function triangleFood(height, material, y, parent) {
    const geometry = geo(`triangle-food-${height}`, () => {
      const shape = new THREE.Shape(); shape.moveTo(-0.12, -0.1); shape.lineTo(0.14, -0.1); shape.lineTo(-0.12, 0.14); shape.closePath();
      const g = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, steps: 1 });
      g.rotateX(-Math.PI / 2); return g;
    });
    return mesh(geometry, material, 0, y, 0, parent);
  }
  const sandwichFood = new THREE.Group(); heldFood.add(sandwichFood); sandwichFood.visible = false;
  triangleFood(0.035, palette.cream, 0.045, sandwichFood);
  triangleFood(0.018, palette.leafLight, 0.08, sandwichFood);
  triangleFood(0.04, palette.woodLight, 0.098, sandwichFood);
  triangleFood(0.035, palette.cream, 0.138, sandwichFood);
  const cakeFood = new THREE.Group(); heldFood.add(cakeFood); cakeFood.visible = false;
  triangleFood(0.02, palette.crust, 0.045, cakeFood);
  triangleFood(0.13, palette.cream, 0.065, cakeFood);
  triangleFood(0.012, palette.bread, 0.195, cakeFood);
  sphere(0.03, palette.terracotta, -0.05, 0.223, -0.01, cakeFood, [0.8, 1.1, 0.8]);
  const handQuantitySign = sign('1点', 0.18, 0.075, 0.2, 0.12, 0.18, { parent: carried, bg: '#264d3f', fg: '#f3e8d2', border: false });
  carried.traverse((object) => { if (object.isMesh) { object.castShadow = false; object.receiveShadow = false; } });

  function resize(width = canvas.clientWidth, height = canvas.clientHeight) {
    width = Math.max(1, width); height = Math.max(1, height);
    viewportHeight = height; lastSvgFrame = -Infinity;
    renderDirty = true;
    camera.aspect = width / height;
    camera.fov = width / height < 0.75 ? 71 : 64;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  }
  function syncCamera() {
    camera.position.set(player.x, player.y + Math.sin(elapsed * 10) * walkAmount * 0.012, player.z);
    camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
    camera.updateMatrixWorld();
  }
  function canOccupy(x, z) {
    const radius = 0.22;
    if (x < -5.22 || x > 5.22 || z < -6.22 || z > 6.12) return false;
    if (inExpansionSection(x, z)) return false;
    return !colliders.some(c => (c.tableId === null || activeTableIds.has(c.tableId)) && x > c.x - c.w - radius && x < c.x + c.w + radius && z > c.z - c.d - radius && z < c.z + c.d + radius);
  }
  function move(forward, strafe, dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const magnitude = Math.hypot(forward, strafe);
    if (!Number.isFinite(magnitude) || magnitude === 0) { walkAmount *= 0.8; return; }
    const normalizer = Math.max(1, magnitude);
    const duration = Math.min(dt, 0.25);
    const steps = Math.max(1, Math.ceil(duration / 0.04));
    const speed = 2.25 * duration / steps;
    const dx = (-Math.sin(player.yaw) * forward + Math.cos(player.yaw) * strafe) / normalizer * speed;
    const dz = (-Math.cos(player.yaw) * forward - Math.sin(player.yaw) * strafe) / normalizer * speed;
    for (let step = 0; step < steps; step++) {
      if (canOccupy(player.x + dx, player.z)) player.x += dx;
      if (canOccupy(player.x, player.z + dz)) player.z += dz;
    }
    walkAmount = Math.min(1, magnitude); renderDirty = true; syncCamera();
  }
  function look(dx, dy) {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    player.yaw -= dx * 0.0036;
    player.pitch = THREE.MathUtils.clamp(player.pitch - dy * 0.0033, -0.95, 0.8);
    renderDirty = true; syncCamera();
  }
  function focus(id) {
    const chosen = targets.find(t => (t.type !== 'table' || activeTableIds.has(t.tableId)) && (t.id === id || (t.type === 'table' && String(t.tableId) === String(id))));
    if (!chosen) return false;
    const dx = chosen.position.x - player.x; const dz = chosen.position.z - player.z;
    player.yaw = Math.atan2(-dx, -dz);
    player.pitch = Math.atan2(chosen.position.y - player.y, Math.hypot(dx, dz));
    player.pitch = THREE.MathUtils.clamp(player.pitch, -0.95, 0.8);
    renderDirty = true; syncCamera(); return true;
  }
  function getTarget() {
    camera.getWorldDirection(direction);
    let best = null; let bestScore = -Infinity;
    for (const item of targets) {
      if (item.type === 'table' && !activeTableIds.has(item.tableId)) continue;
      vector.copy(item.position).sub(camera.position);
      const distance = vector.length();
      if (distance > 2.35) continue;
      vector.normalize();
      const alignment = vector.dot(direction);
      if (alignment < 0.78) continue;
      raycaster.set(camera.position, vector); raycaster.far = Math.max(0, distance - 0.15);
      if (raycaster.intersectObjects(occluders, false).length) continue;
      const score = alignment * 4 - distance * 0.25;
      if (score <= bestScore) continue;
      projected.copy(item.position).project(camera);
      if (Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1) continue;
      let label = item.label;
      if (item.type === 'table') {
        const customer = state?.customers?.find(c => Number(c.table) === item.tableId && c.status !== 'leaving');
        if (customer) label = `${customer.name || 'お客さま'} · ${partySize(customer)}名 · テーブル ${item.tableId}`;
      }
      bestScore = score;
      best = { id: item.id, type: item.type, label, tableId: item.tableId, distance, screenX: (projected.x + 1) / 2, screenY: (1 - projected.y) / 2 };
    }
    return best;
  }
  function setQuality(level) {
    quality = level === 'low' ? 'low' : 'high';
    renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, quality === 'low' ? 1 : 1.5));
    renderer.shadowMap.enabled = rendererType === 'webgl' && quality !== 'low';
    for (let i = 1; i < lights.length; i++) lights[i].visible = quality !== 'low';
    resize(canvas.clientWidth || 1, canvas.clientHeight || 1);
  }

  function update(dt, nextState) {
    dt = Math.min(Math.max(Number(dt) || 0, 0), 0.25);
    elapsed += dt; state = nextState || state;
    syncShopLayout();
    syncEquipment();
    syncMenuBoard();
    const currentCustomers = state?.customers || [];
    const livingIds = new Set();
    let checkoutQueue = 0;
    for (const customer of currentCustomers) {
      const table = WORLD_LAYOUT.tables.find(t => t.id === Number(customer.table)) || WORLD_LAYOUT.tables[0];
      if (!activeTableIds.has(table.id) && customer.status !== 'leaving') continue;
      const queueIndex = customer.status === 'paying' ? checkoutQueue++ : 0;
      for (let memberIndex = 0; memberIndex < partySize(customer); memberIndex++) {
        const id = `${customer.id}:${memberIndex}`; livingIds.add(id);
        if (!customers.has(id)) {
          const model = person(id); model.root.name = `guest-${id}`;
          model.root.position.x += (memberIndex % 2 ? 1 : -1) * 0.16;
          model.root.position.z += Math.floor(memberIndex / 2) * 0.16;
          customers.set(id, model);
        }
        const model = customers.get(id);
        const seat = seatOffsets[memberIndex];
        const isPayer = customer.status === 'paying' && memberIndex === 0;
        const seated = ['waiting', 'ordered', 'eating'].includes(customer.status) || (customer.status === 'paying' && !isPayer);
        const destination = { x: table.x + seat.x, z: table.z + seat.z };
        const routeKey = isPayer ? `paying-${queueIndex}` : customer.status === 'leaving' ? 'leaving' : `table-${table.id}`;
        if (model.routeKey !== routeKey) {
          model.routeKey = routeKey;
          if (isPayer) setWalkingRoute(model, { x: -1.65, z: 0.3 + queueIndex * 0.6 });
          else if (customer.status === 'leaving') {
            const exit = { x: 3.5 + (memberIndex % 2) * 0.22, z: 5.95 };
            setWalkingRoute(model, exit);
            if (model.route.length) model.route.push({ x: exit.x, z: 6.7 + memberIndex * 0.16 });
          } else {
            setWalkingRoute(model, destination, { rotation: seat.rotation, gate: { x: destination.x, z: table.z + Math.sign(seat.z) * 1.45 } });
          }
        }
        const moving = advancePerson(model, dt, 1.5 + memberIndex * 0.025);
        const atSeat = Math.hypot(model.root.position.x - destination.x, model.root.position.z - destination.z) < 0.09;
        const actuallySeated = seated && model.route.length === 1 && atSeat;
        model.seated = actuallySeated;
        model.body.position.y = actuallySeated ? -0.37 : 0;
        if (actuallySeated) model.root.rotation.y = seat.rotation;
        else if (isPayer && !moving) model.root.rotation.y = -Math.PI / 2;
        const walk = !actuallySeated && moving ? Math.sin(elapsed * 7.5 + model.phase) * 0.32 : 0;
        for (const [index, leg] of [model.legL, model.legR].entries()) {
          leg.rotation.x = actuallySeated ? -Math.PI / 2 : walk * (index ? -1 : 1);
          leg.userData.shin.rotation.x = actuallySeated ? Math.PI / 2 : 0;
        }
        model.armL.rotation.x = actuallySeated ? -1.45 : -walk;
        model.armR.rotation.x = actuallySeated ? (customer.status === 'eating' ? -1.45 + Math.sin(elapsed * 1.5 + memberIndex) * 0.22 : -1.45) : walk;
        model.body.rotation.z = Math.sin(elapsed * 1.4 + model.phase) * 0.008;
      }
    }
    for (const [id, model] of customers) {
      if (livingIds.has(id)) continue;
      scene.remove(model.root);
      for (const material of model.materials) { material.dispose(); materials.delete(material); }
      customers.delete(id);
    }
    const staffAnimating = updateEmployees(dt);
    for (const [id, visuals] of tableVisuals) {
      if (!activeTableIds.has(id)) continue;
      const customer = currentCustomers.find(c => Number(c.table) === id && c.status !== 'leaving');
      const dirty = (state?.dirtyTables || []).some(t => Number(typeof t === 'object' ? t.id : t) === id);
      if (customer) visuals.lastQuantity = partySize(customer);
      const showDishes = dirty || customer?.status === 'eating' || customer?.status === 'paying';
      visuals.settings.forEach((setting, index) => { setting.visible = Boolean(showDishes && index < visuals.lastQuantity); });
      visuals.crumbs.visible = dirty;
      const status = customer?.status || (dirty ? 'dirty' : null);
      visuals.marker.visible = Boolean(status && status !== 'leaving');
      if (status && markerMaterials[status]) visuals.marker.material = markerMaterials[status];
      visuals.marker.position.y = 1.76 + Math.sin(elapsed * 2 + id) * 0.035;
    }
    const brewing = Boolean(state?.jobs?.coffee && !state.jobs.coffee.ready);
    for (let i = 0; i < steam.length; i++) {
      const cycle = (elapsed * 0.48 + i / steam.length) % 1;
      const particle = steam[i]; particle.visible = brewing && rendererType === 'webgl';
      particle.position.set(-3 + Math.sin(elapsed + i) * 0.08, 1.5 + cycle * 0.72, -2.1);
      particle.scale.setScalar(0.13 + cycle * 0.22); particle.material.opacity = (1 - cycle) * 0.35;
    }
    ovenGlow.visible = Boolean(state?.jobs?.kitchen && !state.jobs.kitchen.ready);
    const menuId = state?.hand?.menuId || '';
    const carriedItems = state?.hand?.items?.length ? state.hand.items : [{menuId,quantity:state?.hand?.quantity || 1}];
    const handKey = `${menuId}:${carriedItems.map(item=>`${item.menuId}:${item.quantity}`).join('|')}`;
    if (lastHand !== handKey) {
      lastHand = handKey; carried.visible = Boolean(menuId);
      const count = carriedItems.reduce((sum,item)=>sum+item.quantity,0);
      handQuantitySign.userData.setLines(`${Math.max(1,count)}点`);
      const drink = carriedItems.map(item=>menuDefinitions.get(item.menuId)).find(item=>item?.station==='coffee');
      const food = carriedItems.map(item=>menuDefinitions.get(item.menuId)).find(item=>item?.station==='kitchen');
      const mixed = Boolean(drink && food);
      heldCup.visible = Boolean(drink); heldFood.visible = Boolean(food);
      heldCup.position.set(mixed?-0.17:-0.02,0.017,-0.02); heldCup.scale.setScalar(mixed?0.85:1);
      heldFood.position.x = mixed?0.12:0; heldFood.scale.setScalar(mixed?0.75:1);
      const profile = drink?.craftProfile || '';
      heldCup.userData.liquid.material = profile==='matcha'?palette.matcha:['latte','iced_latte','cappuccino','flat_white','milk','milk_tea'].includes(profile)?palette.latte:palette.coffee;
      latteArt.visible = ['latte','cappuccino','flat_white','matcha'].includes(profile);
      const foodProfile = food?.craftProfile || 'sandwich';
      toastFood.visible = ['toast','french_toast'].includes(foodProfile);
      cakeFood.visible = ['cake','yogurt'].includes(foodProfile);
      sandwichFood.visible = !toastFood.visible && !cakeFood.visible;
    }

    carried.position.y = -0.5 + Math.sin(elapsed * 7) * walkAmount * 0.009;
    walkAmount *= 0.94;
    syncCamera();
    if (rendererType === 'svg') {
      const visualKey = `${state?.phase}|${activeSizeId}|${lastEquipmentKey}|${state?.staff?.hired?.hall}:${state?.staff?.hired?.kitchen}|${state?.staff?.shift?.hall}:${state?.staff?.shift?.kitchen}|${state?.staff?.lastAction?.at}|${handKey}|${currentCustomers.map(c => `${c.id}:${c.status}:${c.table}:${partySize(c)}`).join(',')}|${(state?.dirtyTables || []).join(',')}|${Boolean(state?.jobs?.kitchen)}:${state?.jobs?.kitchen?.ready}`;
      if (visualKey !== lastVisualKey) { renderDirty = true; lastVisualKey = visualKey; }
      if (!renderDirty && !staffAnimating && (dt === 0 || currentCustomers.length === 0)) return;
      const now = performance.now();
      if (now - lastSvgFrame < (livingIds.size > 8 ? 90 : 60)) return;
      lastSvgFrame = now;
      renderDirty = false;
      scene.updateMatrixWorld();
      for (const label of svgLabels) {
        const position = label.panel.getWorldPosition(new THREE.Vector3());
        const viewPosition = position.clone().applyMatrix4(camera.matrixWorldInverse);
        const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(label.panel.getWorldQuaternion(new THREE.Quaternion()));
        const facing = Math.abs(normal.dot(position.clone().sub(camera.position).normalize()));
        let parentVisible = true;
        for (let object = label.panel; object; object = object.parent) if (!object.visible) { parentVisible = false; break; }
        label.object.visible = parentVisible && viewPosition.z < -0.1 && facing > 0.12;
        if (!label.object.visible) continue;
        const pixelsPerMetre = viewportHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * -viewPosition.z);
        const width = label.w * pixelsPerMetre * facing; const height = label.h * pixelsPerMetre;
        label.image.setAttribute('x', String(-width / 2)); label.image.setAttribute('y', String(-height / 2));
        label.image.setAttribute('width', String(width)); label.image.setAttribute('height', String(height));
      }
    }
    renderer.render(scene, camera);
  }

  function dispose() {
    for (const geometry of geometryCache.values()) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const texture of textures) texture.dispose();
    renderer.dispose();
  }
  resize(canvas.clientWidth || globalThis.innerWidth || 390, canvas.clientHeight || globalThis.innerHeight || 844);
  syncCamera();
  return { scene, camera, renderer, rendererType, player, resize, update, move, look, getTarget, focus, setQuality, setMenuCatalog, dispose };
}
