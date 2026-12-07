import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { wavelengthToRgb } from './optics-math.js';

const AXIS_Y = 0.55;
const TABLE_Y = -0.45;

function cylinderX(radius, length, material, radial = 32) {
  const geo = new THREE.CylinderGeometry(radius, radius, length, radial);
  geo.rotateZ(Math.PI / 2);
  return new THREE.Mesh(geo, material);
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Bench {
  constructor(renderer, labelHost) {
    this.renderer = renderer;
    this.labelHost = labelHost;
    this.onEyepiece = null;
    this.onHover = null;
    this.components = {};
    this.pickables = [];
    this.installed = 5;
    this.params = null;
    this.clock = 0;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x05080c);
    this.scene.fog = new THREE.Fog(0x05080c, 13, 26);

    this.camera = new THREE.PerspectiveCamera(46, 1, 0.1, 80);
    this.camera.position.set(5.9, 4.2, 8.0);

    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.target.set(0.45, 0.55, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = false;
    this.controls.minDistance = 6.5;
    this.controls.maxDistance = 22;
    this.controls.minPolarAngle = 0.25;
    this.controls.maxPolarAngle = 1.42;
    this.controls.rotateSpeed = 0.55;
    this.controls.zoomSpeed = 0.8;

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();

    this.materials = {
      metal: new THREE.MeshStandardMaterial({ color: 0x1b2127, metalness: 0.88, roughness: 0.34 }),
      black: new THREE.MeshStandardMaterial({ color: 0x0c0f12, metalness: 0.55, roughness: 0.5 }),
      brass: new THREE.MeshStandardMaterial({ color: 0xbe8a4a, metalness: 1, roughness: 0.27 }),
      glass: new THREE.MeshPhysicalMaterial({
        color: 0xa9d9ea,
        metalness: 0,
        roughness: 0.08,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
      glassBright: new THREE.MeshBasicMaterial({
        color: 0x9fe8ff,
        transparent: true,
        opacity: 0.08,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      table: new THREE.MeshStandardMaterial({ color: 0x0a0f14, metalness: 0.55, roughness: 0.62 }),
    };

    this.buildEnvironment();
    this.buildLamp();
    this.buildCondenser();
    this.buildStage();
    this.buildObjective();
    this.buildTube();
    this.buildEyepiece();
    this.buildRays();
    this.buildDust();
    this.buildLabels();
    this.bindPointer();

    this.setInstalled(5);
    this.setSize(1, 1);
  }

  buildEnvironment() {
    const table = new THREE.Mesh(new THREE.BoxGeometry(14, 0.32, 6.8), this.materials.table);
    table.position.set(0, -0.69, 0);
    table.receiveShadow = true;
    this.scene.add(table);

    const edge = new THREE.Mesh(
      new THREE.BoxGeometry(14.04, 0.05, 6.84),
      new THREE.MeshStandardMaterial({ color: 0x1c3440, metalness: 0.8, roughness: 0.4 }),
    );
    edge.position.set(0, -0.84, 0);
    this.scene.add(edge);

    const grid = new THREE.GridHelper(14, 28, 0x17303a, 0x0e1a20);
    grid.position.y = -0.5;
    grid.material.transparent = true;
    grid.material.opacity = 0.32;
    this.scene.add(grid);

    // A faint back wall so the bench has a horizon.
    const wall = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 12),
      new THREE.MeshBasicMaterial({ color: 0x070c12 }),
    );
    wall.position.set(0, 3, -8);
    this.scene.add(wall);

    const amb = new THREE.HemisphereLight(0x35506a, 0x05080b, 0.85);
    this.scene.add(amb);

    const key = new THREE.DirectionalLight(0xbfd9e8, 1.25);
    key.position.set(6, 9, 6);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x2f86a8, 0.85);
    rim.position.set(-6, 4, -5);
    this.scene.add(rim);

    const fill = new THREE.PointLight(0xffb27a, 6, 7, 2);
    fill.position.set(-4.3, 0.55, 0);
    this.scene.add(fill);
  }

  addPost(x, radius = 0.075, top = AXIS_Y) {
    const group = new THREE.Group();
    const height = top - TABLE_Y + 0.15;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 20), this.materials.metal);
    post.position.set(x, TABLE_Y + height / 2, 0);
    group.add(post);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.05, 28), this.materials.black);
    base.position.set(x, TABLE_Y + 0.03, 0);
    group.add(base);
    this.scene.add(group);
    return group;
  }

  buildLamp() {
    const g = new THREE.Group();
    g.userData.id = 'lamp';
    const body = cylinderX(0.34, 0.9, this.materials.black);
    body.position.set(-4.25, AXIS_Y, 0);
    g.add(body);

    for (let i = 0; i < 5; i++) {
      const fin = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.018, 8, 36), this.materials.brass);
      fin.rotation.y = Math.PI / 2;
      fin.position.set(-4.62 + i * 0.07, AXIS_Y, 0);
      g.add(fin);
    }

    const cap = cylinderX(0.37, 0.08, this.materials.brass);
    cap.position.set(-3.78, AXIS_Y, 0);
    g.add(cap);

    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.27, 40), new THREE.MeshBasicMaterial({ color: 0xffcf9a }));
    lens.rotation.y = Math.PI / 2;
    lens.position.set(-3.735, AXIS_Y, 0);
    g.add(lens);

    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture(),
        color: 0xffb066,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
        opacity: 0.95,
      }),
    );
    glow.scale.setScalar(1.5);
    glow.position.set(-3.68, AXIS_Y, 0);
    g.add(glow);
    this.lampGlow = glow;

    const light = new THREE.PointLight(0xffb066, 9, 8, 2);
    light.position.set(-3.6, AXIS_Y, 0);
    g.add(light);
    this.lampLight = light;

    this.addPost(-4.25, 0.09);
    g.userData.order = 1;
    this.scene.add(g);
    this.components.lamp = g;
    this.pickables.push(g);
  }

  buildCondenser() {
    const g = new THREE.Group();
    g.userData.id = 'condenser';
    const body = cylinderX(0.42, 0.5, this.materials.metal);
    body.position.set(-2.7, AXIS_Y, 0);
    g.add(body);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.03, 10, 40), this.materials.brass);
    ring.rotation.y = Math.PI / 2;
    ring.position.set(-2.46, AXIS_Y, 0);
    g.add(ring);

    const lens = cylinderX(0.33, 0.1, this.materials.glass);
    lens.position.set(-2.42, AXIS_Y, 0);
    g.add(lens);

    // iris diaphragm
    this.iris = new THREE.Group();
    this.iris.position.set(-3.02, AXIS_Y, 0);
    for (let i = 0; i < 10; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.36, 0.075), this.materials.black);
      blade.position.set(0, 0.02, 0);
      blade.rotation.x = (i / 10) * Math.PI * 2;
      const arm = new THREE.Group();
      arm.rotation.x = (i / 10) * Math.PI * 2;
      blade.position.set(0, 0.2, 0);
      arm.add(blade);
      this.iris.add(arm);
    }
    g.add(this.iris);

    const knob = cylinderX(0.09, 0.12, this.materials.brass);
    knob.position.set(-2.7, AXIS_Y + 0.46, 0.16);
    g.add(knob);

    this.addPost(-2.7, 0.08);
    g.userData.order = 2;
    this.scene.add(g);
    this.components.condenser = g;
    this.pickables.push(g);
  }

  buildStage() {
    const g = new THREE.Group();
    g.userData.id = 'stage';
    g.position.set(-0.9, 0, 0);

    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.92, 1.15), this.materials.glass);
    plate.position.set(0, AXIS_Y, 0);
    g.add(plate);

    for (const y of [-0.46, 0.46]) {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.06, 1.2), this.materials.brass);
      frame.position.set(0, AXIS_Y + y, 0);
      g.add(frame);
    }
    for (const z of [-0.58, 0.58]) {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.94, 0.05), this.materials.brass);
      frame.position.set(0, AXIS_Y, z);
      g.add(frame);
    }

    // A cover slip and the water drop itself.
    const slip = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.7, 0.7), this.materials.glassBright);
    slip.position.set(0.06, AXIS_Y, 0);
    g.add(slip);

    const dropRing = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.02, 10, 44), this.materials.brass);
    dropRing.rotation.y = Math.PI / 2;
    dropRing.position.set(0.03, AXIS_Y, 0);
    g.add(dropRing);

    const drop = new THREE.Mesh(
      new THREE.SphereGeometry(0.26, 40, 24),
      new THREE.MeshPhysicalMaterial({
        color: 0x8fd8c8,
        metalness: 0,
        roughness: 0.12,
        transparent: true,
        opacity: 0.4,
        emissive: 0x0e5b46,
        emissiveIntensity: 0.6,
        depthWrite: false,
      }),
    );
    drop.scale.set(0.18, 1, 1);
    drop.position.set(0.02, AXIS_Y, 0);
    g.add(drop);
    this.drop = drop;

    const dropGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture(),
        color: 0x7fffc4,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
        opacity: 0.36,
      }),
    );
    dropGlow.scale.setScalar(0.55);
    dropGlow.position.copy(drop.position);
    g.add(dropGlow);
    this.dropGlow = dropGlow;

    // stage clips
    for (const z of [-0.42, 0.42]) {
      const clip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, 0.2), this.materials.brass);
      clip.position.set(0, AXIS_Y + 0.44, z);
      g.add(clip);
    }

    // focus knob
    const knob = cylinderX(0.14, 0.12, this.materials.brass);
    knob.position.set(0.28, AXIS_Y - 0.82, 0.2);
    knob.rotation.x = Math.PI / 2;
    g.add(knob);
    this.focusKnob = knob;

    this.addPost(-0.9, 0.09);
    g.userData.order = 3;
    this.scene.add(g);
    this.components.stage = g;
    this.pickables.push(g);
  }

  buildObjective() {
    const g = new THREE.Group();
    g.userData.id = 'objective';
    const turret = cylinderX(0.38, 0.26, this.materials.metal);
    turret.position.set(0.78, AXIS_Y, 0);
    g.add(turret);

    const barrel = cylinderX(0.16, 0.62, this.materials.black);
    barrel.position.set(1.16, AXIS_Y, 0);
    g.add(barrel);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.165, 0.026, 10, 36),
      new THREE.MeshStandardMaterial({ color: 0x6fc9ff, emissive: 0x6fc9ff, emissiveIntensity: 0.25, metalness: 0.8, roughness: 0.3 }),
    );
    ring.rotation.y = Math.PI / 2;
    ring.position.set(1.32, AXIS_Y, 0);
    g.add(ring);
    this.objectiveRing = ring;

    const tip = new THREE.Mesh(new THREE.CircleGeometry(0.13, 40), new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.55 }));
    tip.rotation.y = Math.PI / 2;
    tip.position.set(1.475, AXIS_Y, 0);
    g.add(tip);

    this.addPost(0.85, 0.1);
    g.userData.order = 4;
    this.scene.add(g);
    this.components.objective = g;
    this.pickables.push(g);
  }

  buildTube() {
    const tube = cylinderX(0.18, 1.9, this.materials.metal);
    tube.position.set(2.35, AXIS_Y, 0);
    this.scene.add(tube);
    for (const x of [1.5, 2.3, 3.22]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.02, 8, 32), this.materials.brass);
      ring.rotation.y = Math.PI / 2;
      ring.position.set(x, AXIS_Y, 0);
      this.scene.add(ring);
    }
  }

  buildEyepiece() {
    const g = new THREE.Group();
    g.userData.id = 'eyepiece';
    const body = cylinderX(0.24, 0.58, this.materials.black);
    body.position.set(3.72, AXIS_Y, 0);
    g.add(body);

    const cup = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.07, 14, 40), this.materials.black);
    cup.rotation.y = Math.PI / 2;
    cup.position.set(4.04, AXIS_Y, 0);
    g.add(cup);

    const glass = new THREE.Mesh(new THREE.CircleGeometry(0.23, 40), new THREE.MeshBasicMaterial({ color: 0xcfefff, transparent: true, opacity: 0.55 }));
    glass.rotation.y = Math.PI / 2;
    glass.position.set(4.0, AXIS_Y, 0);
    g.add(glass);

    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture(),
        color: 0x9fd8ff,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
        opacity: 0.22,
      }),
    );
    glow.scale.setScalar(0.8);
    glow.position.set(4.12, AXIS_Y, 0);
    g.add(glow);

    g.userData.order = 5;
    this.scene.add(g);
    this.components.eyepiece = g;
    this.pickables.push(g);
  }

  buildRays() {
    const rays = 11;
    const segments = 5;
    const verts = rays * segments * 2;
    const pos = new Float32Array(verts * 3);
    const col = new Float32Array(verts * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.rayGeo = geo;
    this.rayMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.rays = new THREE.LineSegments(geo, this.rayMat);
    this.rays.frustumCulled = false;
    this.scene.add(this.rays);
  }

  buildDust() {
    const n = 260;
    const pos = new Float32Array(n * 3);
    this.dustSpeeds = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = -4.2 + Math.random() * 8;
      pos[i * 3 + 1] = AXIS_Y + (Math.random() - 0.5) * 0.7;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 1.1;
      this.dustSpeeds[i] = 0.01 + Math.random() * 0.05;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.dustGeo = geo;
    const mat = new THREE.PointsMaterial({
      color: 0xffd2a0,
      size: 0.014,
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.dust = new THREE.Points(geo, mat);
    this.dust.frustumCulled = false;
    this.scene.add(this.dust);
  }

  buildLabels() {
    const defs = [
      { id: 'lamp', text: 'ИСТОЧНИК' },
      { id: 'condenser', text: 'КОНДЕНСОР' },
      { id: 'stage', text: 'КАПЛЯ' },
      { id: 'objective', text: 'ОБЪЕКТИВ' },
      { id: 'eyepiece', text: 'ОКУЛЯР' },
    ];
    this.labels = {};
    for (const d of defs) {
      const el = document.createElement('div');
      el.className = 'bench-label';
      el.textContent = d.text;
      el.dataset.id = d.id;
      this.labelHost.appendChild(el);
      this.labels[d.id] = el;
    }
  }

  bindPointer() {
    const canvas = this.renderer.domElement;
    const move = (e) => {
      if (!this.controls.enabled) return;
      const rect = canvas.getBoundingClientRect();
      this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this.pickables, true);
      let id = null;
      if (hits.length) {
        let obj = hits[0].object;
        while (obj && !obj.userData.id) obj = obj.parent;
        if (obj && obj.visible) id = obj.userData.id;
      }
      canvas.style.cursor = id === 'eyepiece' ? 'pointer' : id ? 'help' : 'grab';
      if (this.onHover) this.onHover(id);
      this.hovered = id;
    };
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerleave', () => {
      this.hovered = null;
      if (this.onHover) this.onHover(null);
    });
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.controls.enabled) return;
      if (e.button !== 0) return;
      const rect = canvas.getBoundingClientRect();
      this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this.pickables, true);
      if (!hits.length) return;
      let obj = hits[0].object;
      while (obj && !obj.userData.id) obj = obj.parent;
      if (!obj || !obj.visible) return;
      if (obj.userData.id === 'eyepiece' && this.onEyepiece) this.onEyepiece();
      if (obj.userData.id === 'objective' && this.onObjective) this.onObjective();
      if (obj.userData.id === 'stage' && this.onStage) this.onStage();
    });
  }

  setInstalled(count) {
    this.installed = count;
    for (const [id, group] of Object.entries(this.components)) {
      const order = group.userData.order;
      const visible = count >= order;
      if (visible && !group.visible) {
        group.visible = true;
        group.scale.setScalar(0.82);
      }
      if (!visible) group.visible = false;
    }
    this.rays.visible = count >= 5;
    this.dust.visible = count >= 5;
    if (this.labels) {
      for (const [id, el] of Object.entries(this.labels)) {
        const order = this.components[id]?.userData.order ?? 0;
        el.classList.toggle('is-hidden', count < order);
      }
    }
  }

  setParams(p) {
    this.params = p;
    const [r, g, b] = wavelengthToRgb(p.wavelength);
    const color = new THREE.Color(`rgb(${r}, ${g}, ${b})`);

    this.rayMat.color = color;
    this.lampLight.color.copy(new THREE.Color(0xffb066).lerp(color, 0.45));
    this.lampGlow.material.color.copy(new THREE.Color(0xffb066).lerp(color, 0.5));

    const irisR = 0.1 + 0.36 * p.aperture;
    this.iris.children.forEach((arm) => {
      arm.children[0].position.y = 0.1 + irisR;
    });

    const ringColor = new THREE.Color(p.objective.ring);
    this.objectiveRing.material.color.copy(ringColor);
    this.objectiveRing.material.emissive.copy(ringColor);

    const focusShift = p.focus * 0.012;
    this.components.stage.position.x = -0.9 + focusShift;
    this.focusKnob.rotation.x = p.focus * 3.2;

    const dropColor =
      p.modality === 3 ? new THREE.Color(0x5f7dff) : p.modality === 1 ? new THREE.Color(0x5fd8ff) : new THREE.Color(0x7fffc4);
    this.dropGlow.material.color.copy(dropColor);
    this.dropGlow.material.opacity = p.modality === 3 ? 0.55 : 0.32;

    // labels
    if (this.labels) {
      this.labels.objective.textContent = `ОБЪЕКТИВ ${p.objective.label}`;
      this.labels.eyepiece.textContent = 'ОКУЛЯР 10×';
    }

    this.updateRays();
  }

  updateRays() {
    const p = this.params;
    if (!p) return;
    const irisR = 0.1 + 0.36 * p.aperture;
    const objR = 0.12 + 0.26 * (p.objective.na / 1.25);
    const focusShift = p.focus * 0.012;
    const [r, g, b] = wavelengthToRgb(p.wavelength);
    const pos = this.rayGeo.getAttribute('position');
    const col = this.rayGeo.getAttribute('color');
    const rings = 11;
    let v = 0;
    const pts = [];
    const segments = 5;

    for (let i = 0; i < rings; i++) {
      const th = (i / rings) * Math.PI * 2;
      const c = Math.cos(th);
      const s = Math.sin(th);
      const p0 = [-4.25, AXIS_Y + c * 0.1, s * 0.1];
      const p1 = [-2.95, AXIS_Y + c * irisR, s * irisR];
      const p2 = [-0.9 + focusShift, AXIS_Y, 0];
      const p3 = [1.05, AXIS_Y + c * objR, s * objR];
      const p4 = [2.3, AXIS_Y + c * objR * 0.55, s * objR * 0.55];
      const p5 = [4.02, AXIS_Y + c * 0.035, s * 0.035];
      pts.push([p0, p1], [p1, p2], [p2, p3], [p3, p4], [p4, p5]);

      for (let k = 0; k < segments; k++) {
        const [a, bb] = pts[pts.length - segments + k];
        for (const pt of [a, bb]) {
          pos.setXYZ(v, pt[0], pt[1], pt[2]);
          col.setXYZ(v, r / 255, g / 255, b / 255);
          v++;
        }
      }
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
  }

  setSize(w, h) {
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.width = w;
    this.height = h;
  }

  setActive(active) {
    this.controls.enabled = active;
    this.renderer.domElement.style.cursor = active ? 'grab' : 'default';
  }

  update(dt) {
    this.clock += dt;
    this.controls.update();

    // little breathing of the light source
    if (this.lampLight) {
      this.lampLight.intensity = 9 + Math.sin(this.clock * 13.2) * 0.18 + Math.sin(this.clock * 7.1) * 0.12;
      this.lampGlow.material.opacity = 0.92 + Math.sin(this.clock * 9.3) * 0.05;
    }

    if (this.dust && this.dust.visible) {
      const arr = this.dustGeo.getAttribute('position');
      for (let i = 0; i < this.dustSpeeds.length; i++) {
        let x = arr.getX(i) + this.dustSpeeds[i] * dt;
        if (x > 4.15) x = -4.25;
        arr.setX(i, x);
      }
      arr.needsUpdate = true;
    }

    for (const group of Object.values(this.components)) {
      if (group.visible && group.scale.x < 0.999) {
        const k = 1 - Math.pow(0.001, dt);
        const s = group.scale.x + (1 - group.scale.x) * k;
        group.scale.setScalar(s);
      }
    }

    if (this.params && this.labels) {
      const v = new THREE.Vector3();
      const positions = {
        lamp: [-4.02, AXIS_Y + 0.95, 0],
        condenser: [-2.7, AXIS_Y + 0.95, 0],
        stage: [-0.9 + this.params.focus * 0.012, AXIS_Y + 1.15, 0],
        objective: [1.15, AXIS_Y + 0.78, 0],
        eyepiece: [3.94, AXIS_Y + 1.05, 0],
      };
      for (const [id, el] of Object.entries(this.labels)) {
        const p = positions[id];
        if (!p) continue;
        v.set(p[0], p[1], p[2]).project(this.camera);
        const x = (v.x * 0.5 + 0.5) * this.width;
        const y = (-v.y * 0.5 + 0.5) * this.height;
        const behind = v.z > 1;
        el.style.transform = `translate(-50%, -100%) translate(${x}px, ${y}px)`;
        el.classList.toggle('is-hidden', behind || (this.installed < (this.components[id]?.userData.order ?? 0)));
      }
    }
  }
}
