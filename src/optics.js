import * as THREE from 'three';

const BASE_VERT = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const BLUR_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D tMap;
uniform vec2 texel;
uniform vec2 dir;
// Symmetric Gaussian taps, precomputed on the CPU once per frame. Doing the
// exp() here would cost one transcendental per pixel per tap, which is the
// single most expensive thing in the whole eyepiece pass.
uniform float weights[10];

void main() {
  vec4 acc = texture(tMap, vUv) * weights[0];
  float wsum = weights[0];
  for (int i = 1; i <= 9; i++) {
    float x = float(i);
    float w = weights[i];
    acc += texture(tMap, vUv + dir * texel * x) * w;
    acc += texture(tMap, vUv - dir * texel * x) * w;
    wsum += w * 2.0;
  }
  fragColor = acc / wsum;
}
`;

const FINAL_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D tTransH;
uniform sampler2D tFluorH;
uniform sampler2D tSharp;
uniform sampler2D tSharpF;

uniform vec2 texel;
uniform float sigma;
uniform float defocus;
uniform float na;
uniform float lambda;
uniform float aperture;
uniform float contrast;
uniform float chroma;
uniform float spherical;
uniform int modality;
uniform vec3 fluorFilter;
uniform float excitation;
uniform float bleach;
uniform float time;
uniform float aspect;
uniform float condenser;
uniform float dfLeak;
uniform float kohlerX;
uniform float kohlerY;
uniform float fieldDia;
uniform float psf;
uniform float exposure;
uniform float noise;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

vec4 blurV(sampler2D tex, vec2 uv) {
  float s = clamp(sigma, 0.55, 6.0);
  vec4 acc = vec4(0.0);
  float wsum = 0.0;
  for (int i = -9; i <= 9; i++) {
    float x = float(i);
    float w = exp(-(x * x) / (2.0 * s * s));
    acc += texture(tex, uv + vec2(0.0, texel.y) * x) * w;
    wsum += w;
  }
  return acc / wsum;
}

// A cheap Airy-like ring around the sample point. This replaces the infinitely
// sharp mip blur with a visible diffraction pattern when the aperture is wide
// or the specimen is slightly out of focus. Eight taps are enough: the ring is
// already a blur, and every extra tap costs another full-screen fetch.
vec3 psfSample(sampler2D tex, vec2 uv, float radius) {
  vec3 acc = texture(tex, uv).rgb * 0.55;
  float total = 0.55;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.785398;
    acc += texture(tex, uv + vec2(cos(a), sin(a)) * texel * radius).rgb * 0.056;
    total += 0.056;
  }
  return acc / total;
}

void main() {
  vec3 col;
  vec2 kCenter = vec2(0.5) + vec2(kohlerX, kohlerY);
  float fieldR = mix(0.16, 0.54, clamp(fieldDia, 0.0, 1.0));
  float fieldMask = 1.0 - smoothstep(fieldR - 0.025, fieldR + 0.025, distance(vUv, kCenter));
  float illum = 1.0 - 0.2 * length(vUv - kCenter);

  if (modality == 0) {
    // ---- bright field
    vec3 base = blurV(tTransH, vUv).rgb;
    vec3 sharp = texture(tSharp, vUv).rgb;
    float e = length(vec2(dFdx(lum(sharp)), dFdy(lum(sharp))));

    // lateral chromatic aberration: red and blue pulled apart at the edges
    vec2 radial = normalize(vUv - 0.5 + vec2(1e-5));
    vec3 fringe = vec3(
      texture(tSharp, vUv + radial * chroma * 0.008).r,
      sharp.g,
      texture(tSharp, vUv - radial * chroma * 0.008).b
    );
    base = mix(base, fringe, clamp(e * 16.0 * chroma, 0.0, 0.45));

    // defocus and spherical halo, both from explicit mip levels
    vec3 wide = textureLod(tSharp, vUv, 1.0 + defocus * 5.5).rgb;
    base = mix(base, wide, smoothstep(0.03, 1.0, defocus) * 0.92);
    vec3 halo = textureLod(tSharp, vUv, 2.2 + defocus * 2.5).rgb;
    base = mix(base, halo, spherical * 0.3);

    float ringMix = smoothstep(0.8, 5.0, psf) * 0.3;
    base = mix(base, psfSample(tSharp, vUv, psf), ringMix);

    col = vec3(1.0) + (base - vec3(1.0)) * contrast;
    col *= vec3(0.945, 0.972, 0.94);
    col *= illum * fieldMask;
  } else if (modality == 1) {
    // ---- dark field: only scattered light survives
    vec3 sharp = textureLod(tSharp, vUv, defocus * 3.2).rgb;
    float l = lum(sharp);
    float edge = length(vec2(dFdx(l), dFdy(l)));
    float body = smoothstep(0.56, 0.98, 1.0 - l);
    float scatter = clamp(edge * 15.0, 0.0, 1.3) * (0.35 + 0.8 * aperture);
    col = vec3(0.003, 0.007, 0.011);
    col += scatter * vec3(0.58, 0.86, 1.06);
    col += body * 0.16 * vec3(0.32, 0.66, 0.86);
    float spec = smoothstep(0.7, 0.94, l) * (1.0 - smoothstep(0.94, 1.0, l));
    col += spec * vec3(0.22, 0.45, 0.55) * 0.14;
    col += dfLeak * vec3(0.30, 0.46, 0.52) * (0.55 + 0.45 * illum);
    col *= fieldMask;
    col += (hash(vUv * 900.0 + time) - 0.5) * 0.006;
  } else if (modality == 2) {
    // ---- phase contrast: optical path differences become halos
    float l = lum(textureLod(tSharp, vUv, 0.35).rgb);
    float w = lum(textureLod(tSharp, vUv, 2.4 + defocus * 2.0).rgb);
    float wide = lum(textureLod(tSharp, vUv, 5.0).rgb);
    float hp = l - w;
    col = vec3(0.575, 0.60, 0.572);
    col += hp * 4.4 * (0.75 + aperture * 0.6) * vec3(0.9, 1.0, 0.92);
    col += (wide - l) * 0.55;
    col *= illum * fieldMask;
    col *= 0.96 + 0.04 * smoothstep(0.0, 0.8, 1.0 - length(vUv - 0.5));
  } else {
    // ---- epifluorescence
    vec3 f = blurV(tFluorH, vUv).rgb;
    vec3 wide = textureLod(tSharpF, vUv, 3.0).rgb;

    vec3 fl = vec3(0.0);
    fl += vec3(1.0, 0.30, 0.16) * f.r * fluorFilter.r;
    fl += vec3(0.22, 1.0, 0.48) * f.g * fluorFilter.g;
    fl += vec3(0.28, 0.48, 1.0) * f.b * fluorFilter.b;

    fl += (vec3(1.0, 0.30, 0.16) * wide.r * fluorFilter.r +
           vec3(0.22, 1.0, 0.48) * wide.g * fluorFilter.g +
           vec3(0.28, 0.48, 1.0) * wide.b * fluorFilter.b) * 0.55;

    fl *= 2.9 * excitation * bleach;
    col = vec3(0.002, 0.004, 0.008) + fl * exposure;
    col += vec3(0.006, 0.010, 0.016) * (0.4 + 0.6 * hash(vUv * 640.0));
  }

  if (modality != 3) {
    col *= exposure;
    col += (hash(vUv * vec2(1920.0, 1080.0) + time * 9.0) - 0.5) * noise;
  }

  // ---- eyepiece geometry
  vec2 p = (vUv - 0.5) * vec2(aspect, 1.0);
  float d = length(p);
  float r = 0.402 * min(1.0, aspect);

  float inside = 1.0 - smoothstep(r - 0.004, r + 0.004, d);
  float vig = smoothstep(r * 0.42, r, d);
  col *= 1.0 - 0.38 * vig;
  col = mix(col, col * vec3(0.92, 0.97, 1.04), vig * 0.7);

  float ring = 1.0 - smoothstep(0.0, 0.006, abs(d - r + 0.003));
  col += ring * vec3(0.16, 0.12, 0.07);

  // dust and sensor grain, only on the glass
  float grain = hash(vUv * vec2(1920.0, 1080.0) + time * 11.0) - 0.5;
  col += grain * 0.018 * inside;

  col *= inside;
  fragColor = vec4(max(col, 0.0), 1.0);
}
`;

export class Optics {
  constructor(renderer, size = 1024) {
    this.renderer = renderer;
    this.size = size;
    // The horizontal blur is a blur: sampling it at half resolution is
    // invisible, and it cuts that pass's fill rate by four.
    const blurSize = Math.max(2, Math.round(size / 2));
    this.rtTrans = new THREE.WebGLRenderTarget(blurSize, blurSize, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
      colorSpace: THREE.NoColorSpace,
    });
    this.rtFluor = new THREE.WebGLRenderTarget(blurSize, blurSize, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
      colorSpace: THREE.NoColorSpace,
    });

    this.weights = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    this.blurMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: BASE_VERT,
      fragmentShader: BLUR_FRAG,
      uniforms: {
        tMap: { value: null },
        texel: { value: new THREE.Vector2(1 / size, 1 / size) },
        dir: { value: new THREE.Vector2(1, 0) },
        weights: { value: this.weights },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.finalMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: BASE_VERT,
      fragmentShader: FINAL_FRAG,
      uniforms: {
        tTransH: { value: this.rtTrans.texture },
        tFluorH: { value: this.rtFluor.texture },
        tSharp: { value: null },
        tSharpF: { value: null },
        texel: { value: new THREE.Vector2(1 / size, 1 / size) },
        sigma: { value: 1 },
        defocus: { value: 0 },
        na: { value: 0.65 },
        lambda: { value: 550 },
        aperture: { value: 0.75 },
        contrast: { value: 1 },
        chroma: { value: 0.18 },
        spherical: { value: 0.08 },
        modality: { value: 0 },
        fluorFilter: { value: new THREE.Vector3(1, 1, 1) },
        excitation: { value: 0.9 },
        bleach: { value: 1 },
        time: { value: 0 },
        aspect: { value: 1 },
        condenser: { value: 0.9 },
        dfLeak: { value: 0 },
        kohlerX: { value: 0 },
        kohlerY: { value: 0 },
        fieldDia: { value: 0.9 },
        psf: { value: 1 },
        exposure: { value: 1 },
        noise: { value: 0.02 },
      },
      depthTest: false,
      depthWrite: false,
    });

    const geo = new THREE.PlaneGeometry(2, 2);
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(geo, this.blurMat);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  setTextures(transTexture, fluorTexture) {
    this.transTexture = transTexture;
    this.fluorTexture = fluorTexture;
  }

  render(params) {
    const { renderer, blurMat, finalMat } = this;
    const { transTexture, fluorTexture } = this;
    if (!transTexture) return;

    const na = params.effectiveNa ?? params.objective.na;
    const sigma = 0.9 + 3.1 * Math.pow(1 - na / 1.25, 1.15) + (1 - params.aperture) * 1.15;
    const s = Math.min(6, Math.max(0.55, sigma));
    const w = this.weights;
    for (let i = 0; i < 10; i++) w[i] = Math.exp(-(i * i) / (2 * s * s));

    // horizontal blur: transmitted light
    blurMat.uniforms.tMap.value = transTexture;
    blurMat.uniforms.dir.value.set(1, 0);
    this.quad.material = blurMat;
    renderer.setRenderTarget(this.rtTrans);
    renderer.render(this.scene, this.camera);

    // horizontal blur: fluorescence. Only the epifluorescence mode reads this
    // target, so the other three modes skip a full-screen pass.
    if (params.modality === 3) {
      blurMat.uniforms.tMap.value = fluorTexture;
      this.quad.material = blurMat;
      renderer.setRenderTarget(this.rtFluor);
      renderer.render(this.scene, this.camera);
    }

    // vertical blur + optical composition
    const u = finalMat.uniforms;
    u.tSharp.value = transTexture;
    u.tSharpF.value = fluorTexture;
    u.sigma.value = sigma;
    u.defocus.value = params.defocus;
    u.na.value = na;
    u.lambda.value = params.wavelength;
    u.aperture.value = params.aperture;
    u.contrast.value = 1.18 + 0.72 * params.aperture;
    u.chroma.value = params.chromatic;
    u.spherical.value = params.spherical;
    u.modality.value = params.modality;
    u.fluorFilter.value.set(params.filter[0], params.filter[1], params.filter[2]);
    u.excitation.value = params.excitation;
    u.bleach.value = params.bleach;
    u.time.value = params.time;
    u.condenser.value = params.condenserNa ?? 0.9;
    u.dfLeak.value = params.dfLeak ?? 0;
    u.kohlerX.value = params.kohlerX ?? 0;
    u.kohlerY.value = params.kohlerY ?? 0;
    u.fieldDia.value = params.fieldDia ?? 0.9;
    u.psf.value = params.psf ?? 1;
    u.exposure.value = params.exposure ?? 1;
    u.noise.value = params.noise ?? 0.02;
    const size = new THREE.Vector2();
    renderer.getSize(size);
    u.aspect.value = size.x / Math.max(1, size.y);

    this.quad.material = finalMat;
    renderer.setRenderTarget(null);
    renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.rtTrans.dispose();
    this.rtFluor.dispose();
    this.blurMat.dispose();
    this.finalMat.dispose();
  }
}
