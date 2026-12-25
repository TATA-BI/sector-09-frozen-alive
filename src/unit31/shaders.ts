// All coordinates are "virtual" units: 1000 units tall in the reference 16:10 layout.
const COMMON = `#version 300 es
precision highp float;

uniform vec2 uV;          // virtual viewport size
uniform vec2 uRes;        // framebuffer size
uniform float uTime;
uniform vec2 uMouse;      // -1..1, smoothed
uniform sampler2D uAwake, uDormant, uMask, uWord, uUI;
uniform float uZoom, uWordOn, uWordPix, uGlitch, uHud;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 5; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + 17.1;
    a *= 0.5;
  }
  return s;
}

vec2 cover(vec2 p) {
  float s = max(uV.x / 1600.0, uV.y / 1000.0);
  return (p - uV * 0.5) / s + vec2(800.0, 500.0);
}

// The living plate: depth parallax, a drifting visor gradient and glints on the crystals.
vec3 awake(vec2 p, out float fg) {
  vec2 q = (cover(p) - vec2(808.0, 430.0)) / uZoom + vec2(808.0, 430.0);
  vec2 uv = q / vec2(1600.0, 1000.0);
  float dep = texture(uMask, uv).g;
  uv += uMouse * (dep - 0.35) * vec2(0.0065, 0.0055);
  vec3 m = texture(uMask, uv).rgb;
  fg = m.r;

  float t = uTime * 0.22;
  vec2 w = vec2(
    vnoise(uv * 5.0 + vec2(t, -t * 0.7)) - 0.5,
    vnoise(uv * 5.0 + vec2(9.0 - t * 0.8, t)) - 0.5
  );
  vec3 c = texture(uAwake, uv).rgb;

  // The window reflection sits on the glass, so it stays put while the colour moves under it
  vec2 r = (uv - vec2(0.575, 0.29)) / vec2(0.055, 0.10);
  float refl = smoothstep(1.5, 0.9, length(r));
  float e = length((uv - vec2(0.507, 0.416)) / vec2(0.150, 0.199));
  float in_ = smoothstep(1.0, 0.5, e) * (1.0 - 0.85 * smoothstep(0.55, 0.62, uv.x) * smoothstep(0.36, 0.46, uv.y));
  c = mix(c, texture(uAwake, uv + w * vec2(0.085, 0.125) * in_).rgb, step(e, 1.0) * (1.0 - refl));

  // Remap coral/peach/orange channels to cosmic violet-neon, electric purple & lavender-amethyst
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float warmth = max(0.0, c.r - min(c.g, c.b));
  float visorDist = length((uv - vec2(0.507, 0.416)) / vec2(0.155, 0.205));
  float visorMask = smoothstep(1.16, 0.68, visorDist);

  // Softly isolate the electric purple / soft lavender-amethyst glow heart inside the visor
  float coreDist = length((uv - vec2(0.535, 0.402)) / vec2(0.098, 0.132));
  float coreGlow = smoothstep(1.18, 0.16, coreDist) * visorMask;

  // Cosmic violet & lavender-amethyst ramps
  vec3 abyssViolet = vec3(0.11, 0.03, 0.26);
  vec3 electricPurple = vec3(0.50, 0.14, 0.94);
  vec3 lavenderAmethyst = vec3(0.84, 0.62, 1.00);
  vec3 violetNeon = vec3(0.72, 0.24, 1.00);
  vec3 softLavenderHi = vec3(0.95, 0.82, 1.00);

  // Frost crystal ramp: deep indigo-violet shadows -> electric purple -> soft lavender-amethyst tips
  vec3 crystalRamp = mix(
    abyssViolet,
    mix(electricPurple, lavenderAmethyst, smoothstep(0.36, 0.82, luma)),
    smoothstep(0.08, 0.50, luma)
  );
  // Subtle electric neon rim kiss on crystal facets facing the visor light
  float crystalNeonKiss = smoothstep(0.48, 0.88, luma) * smoothstep(0.32, 0.68, uv.x) * 0.28;
  crystalRamp = mix(crystalRamp, violetNeon, crystalNeonKiss);

  // Visor ramp: deep cosmic violet edge -> vibrant electric purple -> glowing lavender-amethyst heart
  vec3 visorRimCol = mix(vec3(0.24, 0.05, 0.52), violetNeon, smoothstep(0.22, 0.72, luma));
  vec3 visorCoreCol = mix(electricPurple * 1.12, softLavenderHi, smoothstep(0.34, 0.86, luma));
  vec3 visorCol = mix(visorRimCol, visorCoreCol, smoothstep(0.10, 0.76, coreGlow + smoothstep(0.60, 0.92, luma) * 0.42));

  // Blend strictly over warm chromatic pixels so neutral suit/helmet & window reflection stay photorealistic
  float chromaAmt = smoothstep(0.045, 0.22, warmth) * (1.0 - refl * 0.88);
  vec3 shifted = mix(crystalRamp, visorCol, visorMask);
  // Preserve organic local micro-contrast and luminous depth from the original plate
  float microContrast = clamp(luma / max(dot(shifted, vec3(0.2126, 0.7152, 0.0722)), 0.08), 0.76, 1.34);
  shifted *= mix(1.0, microContrast, 0.42);
  c = mix(c, shifted, clamp(chromaAmt * 1.15, 0.0, 0.97));

  float L = max(c.r, max(c.g, c.b));
  float violetFrostMask = smoothstep(0.05, 0.16, c.b - min(c.r, c.g)) * (1.0 - smoothstep(0.34, 0.52, dep)) * (1.0 - m.b);
  float sp = vnoise(q * 0.45);
  float ph = vnoise(q * 0.05 + 4.0) * 40.0;
  vec3 glintColor = mix(vec3(0.76, 0.42, 1.00), vec3(0.96, 0.84, 1.00), step(0.55, fract(ph)));
  c += smoothstep(0.79, 0.97, sp) * smoothstep(0.34, 0.78, L) * violetFrostMask * pow(0.5 + 0.5 * sin(uTime * 2.1 + ph), 6.0) * glintColor;
  c *= 1.0 + 0.06 * sin(uTime * 0.9) * smoothstep(0.08, 0.38, c.b - min(c.r, c.g) + coreGlow * 0.35);
  return c;
}

vec4 pixWord(vec2 p) {
  float col = floor(p.x / uV.x * 9.0);
  float g = step(0.9, hash(vec2(col, floor(uTime * 0.7)))) * step(0.35, fract(uTime * 0.7)) * step(fract(uTime * 0.7), 0.62);
  float px = max(uWordPix, g * uGlitch * 14.0);
  if (px < 1.5) return texture(uWord, p / uV);
  vec2 c = (floor(p / px) + 0.5) * px;
  vec4 s = textureLod(uWord, c / uV, log2(px * float(textureSize(uWord, 0).x) / uV.x) - 0.6);
  return s * mix(1.0, 0.55 + 0.45 * hash(floor(p / px)), clamp(px / 30.0, 0.0, 1.0));
}

// Awake plate + the giant word standing behind the helmet and the growth.
vec3 scene(vec2 p) {
  float fg;
  vec3 c = awake(p, fg);
  if (uWordOn > 0.001) {
    vec4 w = pixWord(p);
    vec2 cell = floor(p / max(uWordPix, 3.0));
    float on = step(hash(cell + 3.7), uWordOn * 1.02);
    float occ = max(
      smoothstep(0.93, 1.0, fg),
      smoothstep(0.5, 0.78, fg) * 0.8 * smoothstep(0.36, 0.62, vnoise(p * 0.09) + vnoise(p * 0.31) * 0.3)
    );
    c = mix(c, w.rgb / max(w.a, 0.001), w.a * on * (1.0 - occ) * 0.97);
  }
  return c;
}
`;

export const FULL_VS = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const BG_FS =
  COMMON +
  `
out vec4 o;
void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uRes * uV;
  vec3 c = scene(p);

  // Printed halftone creeping in from the lower-left corner
  vec2 g = fract(p / 8.0) - 0.5;
  float a = smoothstep(560.0, 40.0, length((p - vec2(0.0, uV.y - 90.0)) * vec2(1.0, 1.35))) * uHud;
  c *= 1.0 - 0.62 * smoothstep(0.30, 0.20, length(g)) * smoothstep(0.05, 0.5, a) * 0.8;
  c *= 1.0 - 0.28 * a;
  c *= 1.0 - 0.22 * smoothstep(0.55, 1.05, length((p / uV - 0.5) * vec2(1.25, 1.1)));

  if (uHud > 0.001) {
    vec4 u = texture(uUI, p / uV);
    float n = hash(floor(p / vec2(7.0, 4.0))) * 0.7 + hash(vec2(floor(p.y / 7.0), 2.0)) * 0.3;
    c = mix(c, u.rgb / max(u.a, 0.001), u.a * step(n, uHud * 1.01));
  }

  c += (hash(gl_FragCoord.xy + fract(uTime) * 91.0) - 0.5) * 0.022;
  o = vec4(c, 1.0);
}
`;

const POLY = `
uniform vec2 uPoly[6];
uniform int uN;
uniform float uRound;

// Signed distance to the rounded pane; yz = outward direction
vec3 sdPane(vec2 p) {
  float best = 1e9;
  float s = 1.0;
  vec2 bv = vec2(0.0);
  for (int i = 0, j = uN - 1; i < uN; j = i, i++) {
    vec2 e = uPoly[j] - uPoly[i];
    vec2 w = p - uPoly[i];
    vec2 b = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
    float d = dot(b, b);
    if (d < best) {
      best = d;
      bv = b;
    }
    bvec3 c = bvec3(p.y >= uPoly[i].y, p.y < uPoly[j].y, e.x * w.y > e.y * w.x);
    if (all(c) || all(not(c))) s = -s;
  }
  float d = s * sqrt(best);
  return vec3(d - uRound, normalize(bv + 1e-5) * s);
}
`;

// Lead came between the panes and the dark socket under each one. Static.
export const LEAD_VS = `#version 300 es
in vec2 aP;
uniform vec2 uV;
uniform vec4 uBox;
out vec2 vP;
void main() {
  vP = mix(uBox.xy, uBox.zw, aP);
  gl_Position = vec4(vP / uV * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
}
`;

export const LEAD_FS = `#version 300 es
precision highp float;
in vec2 vP;
out vec4 o;
uniform vec2 uV;
uniform float uLand, uAA;
uniform vec2 uCell[6];
uniform int uCN;
${POLY}

float cellD(vec2 p) {
  float d = -1e9;
  for (int i = 0; i < uCN; i++) {
    vec2 a = uCell[i];
    vec2 b = uCell[(i + 1) % uCN];
    vec2 n = normalize(vec2(b.y - a.y, a.x - b.x));
    d = max(d, dot(p - a, n));
  }
  return d;
}

void main() {
  if (cellD(vP) > 0.6) discard;
  vec3 s = sdPane(vP);
  float d = s.x;
  vec2 u = vP / uV;
  float l = 0.90 - 0.24 * smoothstep(0.45, 1.0, u.x) + 0.05 * sin(vP.x * 0.011 + vP.y * 0.017) - 0.05 * u.y;
  l += 0.12 * dot(s.yz, normalize(vec2(0.5, 0.85))) * smoothstep(8.0, 0.0, d);
  vec3 lead = vec3(1.0, 0.972, 0.965) * l;
  lead *= 1.0 - 0.30 * smoothstep(1.6, 0.2, d);
  vec3 socket = vec3(0.045, 0.036, 0.038) + 0.05 * smoothstep(-26.0, 0.0, d);
  o = vec4(mix(socket, lead, smoothstep(-uAA, uAA, d)), 1.0) * uLand;
}
`;

export const SHARD_VS = `#version 300 es
in vec2 aP;
uniform vec2 uV;
uniform vec4 uBox;
uniform mat4 uM;
out vec2 vP;
void main() {
  vP = mix(uBox.xy, uBox.zw, aP);
  vec4 q = uM * vec4(vP, 0.0, 1.0);
  float f = 1500.0;
  float w = max(0.05, 1.0 - q.z / f);
  vec2 s = uV * 0.5 + (q.xy - uV * 0.5) / w;
  gl_Position = vec4((s / uV * vec2(2.0, -2.0) + vec2(-1.0, 1.0)) * w, 0.0, w);
}
`;

export const SHARD_FS =
  COMMON +
  POLY +
  `
in vec2 vP;
out vec4 o;
uniform vec2 uC1[4], uC2[4];
uniform int uShard, uHas2;
uniform float uOpen, uFlash, uLand, uSealR, uClearR, uAA, uHot;
uniform vec2 uClick, uTilt;

float sdLine(vec2 p, vec2 c[4]) {
  float b = 1e9;
  float s = 1.0;
  for (int i = 0; i < 3; i++) {
    vec2 e = c[i + 1] - c[i];
    vec2 w = p - c[i];
    float L = dot(e, e);
    if (L < 1.0) continue;
    float h = dot(w, e) / L;
    h = clamp(h, i == 0 ? -9.0 : 0.0, (i == 2 || dot(c[min(i + 2, 3)] - c[i + 1], c[min(i + 2, 3)] - c[i + 1]) < 1.0) ? 9.0 : 1.0);
    vec2 q = w - e * h;
    float d = dot(q, q);
    if (d < b) {
      b = d;
      s = sign(e.x * w.y - e.y * w.x);
    }
  }
  return s * sqrt(b);
}

vec3 dormant(vec2 p) {
  vec3 d = texture(uDormant, cover(p) / vec2(1600.0, 1000.0)).rgb;
  float dl = dot(d, vec3(0.2126, 0.7152, 0.0722));
  float dw = max(0.0, d.r - min(d.g, d.b));
  vec3 frostTint = mix(vec3(0.14, 0.06, 0.28), vec3(0.62, 0.44, 0.84), smoothstep(0.18, 0.68, dl));
  vec3 lavenderTint = vec3(0.84, 0.68, 0.98) * smoothstep(0.35, 0.90, dl);
  d = mix(d * vec3(0.97, 0.95, 1.03), mix(frostTint, lavenderTint, 0.32), smoothstep(0.03, 0.16, dw) * 0.82);
  return d;
}

void main() {
  vec2 p = vP;
  vec3 s = sdPane(p);
  float d = s.x;
  vec2 n = s.yz;
  if (d > uAA) discard;

  float c1 = sdLine(p, uC1);
  float c2 = uHas2 == 1 ? sdLine(p, uC2) : -1e4;
  float cut = uShard == 3 ? -min(abs(c1), abs(c2)) : (uShard == 0 ? c1 : max(-c1, uShard == 1 ? c2 : -c2));
  float a = (1.0 - smoothstep(-uAA, uAA, d)) * (uShard == 3 ? 1.0 : 1.0 - smoothstep(-uAA, uAA, cut));
  if (a < 0.003) discard;

  vec2 sp = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uRes * uV;
  float bev = smoothstep(-15.0, 0.0, d);
  vec2 rf = -n * bev * bev * 22.0 + uTilt;

  // Dormant plate is baked into the glass; the awake one is seen through it
  float ds = distance(p, uV * vec2(0.49, 0.45)) - uSealR;
  float dc = uClearR - distance(p, uClick);
  float nz = min(abs(ds), abs(dc)) < 340.0 ? fbm(p * 0.013) + 0.25 * fbm(p * 0.05) : 0.6;
  float seal = smoothstep(-22.0, 22.0, ds + (nz - 0.6) * 330.0);
  float cl = smoothstep(-20.0, 20.0, dc - (nz - 0.6) * 300.0);
  float asleep = seal * (1.0 - cl);

  vec3 aw = asleep < 0.999 ? scene(sp + rf) : vec3(0.0);
  aw = aw * 0.965 + vec3(0.026, 0.018, 0.042);
  vec3 dm = asleep > 0.001 ? dormant(p + rf * 0.7) : vec3(0.0);
  vec3 c = mix(aw, dm, asleep);
  float rim = asleep * (1.0 - asleep) * 4.0;
  c = mix(c, vec3(0.68, 0.36, 1.00), rim * 0.24);

  // Print on the glass
  vec4 u = texture(uUI, (p + rf * 0.35) / uV);
  c = mix(c, u.rgb / max(u.a, 0.001), u.a);

  // Bevel: dark hairline, bright lip, second reflection
  float li = 0.32 + 0.68 * abs(dot(n, normalize(vec2(0.55, 0.83))));
  c *= 1.0 - 0.55 * smoothstep(2.6, 0.0, abs(d + 0.6));
  float air = 1.0 + 1.1 * (1.0 - uLand);
  c += vec3(0.95, 0.91, 1.00) * 0.46 * air * li * smoothstep(1.6, 0.2, abs(d + 3.6));
  c *= 1.0 - 0.22 * smoothstep(3.0, 0.0, abs(d + 6.6));
  c += vec3(0.78, 0.56, 0.98) * 0.18 * air * air * li * smoothstep(1.4, 0.2, abs(d + 10.0));
  c += 0.05 * bev;

  // Crack: hairline at rest, a cut glass edge once it opens
  float ce = -cut;
  float op = clamp(uOpen, 0.0, 1.5);
  float hair = smoothstep(1.5, 0.2, ce);
  c += vec3(0.88, 0.76, 1.00) * hair * (0.15 * (0.35 + vnoise(p * 0.02)) + 0.52 * op);
  c += vec3(0.70, 0.42, 0.98) * op * 0.18 * smoothstep(1.8, 0.3, abs(ce - 7.0));

  // Sheen
  c += 0.038 * uHot * vec3(0.84, 0.68, 1.00);
  float band = dot(p, normalize(vec2(0.8, 0.6)));
  float st = pow(0.5 + 0.5 * sin(band * 0.0125 + uFlash * 4.0), 16.0)
           + 0.7 * pow(0.5 + 0.5 * sin(band * 0.017 - uFlash * 2.5 + 1.7), 40.0);
  c += uFlash * (vec3(0.86, 0.58, 1.00) * st * 0.58 + vec3(0.95, 0.88, 1.00) * smoothstep(-26.0, 0.0, d) * 0.46);

  o = vec4(c, 1.0) * a;
}
`;

export const BIT_VS = `#version 300 es
in vec4 aB;
uniform vec2 uV;
uniform float uPx;
out float vA;
void main() {
  gl_Position = vec4(aB.xy / uV * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
  gl_PointSize = aB.z * uPx;
  vA = aB.w;
}
`;

export const BIT_FS = `#version 300 es
precision highp float;
in float vA;
out vec4 o;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  if (q.x * 0.9 + q.y > 0.32 || q.y < -0.38 + abs(q.x) * 0.7) discard;
  o = vec4(0.95, 0.92, 0.9, 1.0) * vA;
}
`;
