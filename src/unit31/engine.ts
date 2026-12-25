import { FULL_VS, BG_FS, LEAD_VS, LEAD_FS, SHARD_VS, SHARD_FS, BIT_VS, BIT_FS } from './shaders';

type Pt = [number, number];
type PaneNote = [number, number, string, string] | null;
type PaneTuple = [string, string, Pt[][], PaneNote, number];

// Pane geometry, traced on a 1600x1000 artboard
const N: Record<string, Pt> = {
  A: [182, 312],
  B: [532, 355],
  C: [948, 284],
  D: [882, 314],
  E: [1178, 480],
  F: [848, 655],
  G: [1046, 648],
  H: [1600, 378],
  I: [1305, 588],
  J: [222, 642],
  K: [592, 772],
  tl: [0, 0],
  t1: [500, 0],
  t2: [650, 0],
  t3: [1222, 0],
  tr: [1600, 0],
  r2: [1600, 632],
  br: [1600, 1000],
  b2: [812, 1000],
  b1: [430, 1000],
  bl: [0, 1000],
  l2: [0, 716],
  l1: [0, 380],
};

// name, corners (clockwise), cracks, note [star x, y, lines], fly-in order
export const PANE_TUPLES: PaneTuple[] = [
  ['frost', 'tl t1 A l1', [[[400, -30], [262, 160], [195, 350]]], [127, 163, 'frost', 'fine as sugar'], 1],
  ['crack 04', 't1 t2 B A', [[[405, 40], [520, 180], [640, 235]], [[290, 145], [410, 290], [500, 375]]], [371, 145, 'crack 04', 'still moving'], 8],
  ['shell', 't2 t3 C D B', [[[755, -30], [758, 130], [731, 380]], [[960, -30], [935, 170], [908, 340]]], [750, 85, 'shell', 'no longer white'], 9],
  ['wall', 't3 tr H E C', [[[1224, -30], [1240, 230], [1205, 520]], [[1430, -30], [1392, 230], [1382, 470]]], [1294, 242, 'wall', 'giving way'], 4],
  ['counter', 'l1 A B J l2', [[[130, 280], [230, 420], [365, 540]], [[-30, 450], [110, 540], [250, 680]]], null, 5],
  ['visor', 'B D F K J', [[[520, 320], [625, 465], [890, 675]], [[385, 415], [490, 580], [650, 790]]], [612, 484, 'visor', 'lit from inside'], 11],
  ['collar', 'D C E G F', [[[1100, 380], [1027, 437], [993, 500], [925, 690]]], null, 10],
  ['spike', 'E H I G', [[[1140, 480], [1260, 510], [1420, 540]]], null, 6],
  ['air', 'H r2 I', [[[1400, 455], [1530, 560], [1570, 660]]], [1432, 563, 'air', 'warm'], 2],
  ['sill', 'l2 J K b1 bl', [[[-30, 758], [120, 772], [210, 745], [650, 756]]], null, 0],
  ['chest', 'K F G b2 b1', [[[728, 670], [768, 800], [792, 1030]]], null, 7],
  ['shoulder', 'G I r2 br b2', [[[1225, 570], [1330, 740], [1515, 1030]]], null, 3],
];

const CROSSES: Pt[] = [
  [421, 320],
  [798, 335],
  [1178, 331],
  [427, 690],
  [800, 702],
  [1176, 702],
];

const INK = '#f1ebe0';
const MONO = '"Kode Mono", ui-monospace, monospace';
const DISPLAY = '"Host Grotesk", "Helvetica Neue", Arial, sans-serif';

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const span = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const outCubic = (x: number) => 1 - (1 - x) ** 3;
const inQuad = (x: number) => x * x;
const inOut = (x: number) => x * x * (3 - 2 * x);
const rnd = (s: number) => {
  const x = Math.sin(s * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

interface PaneState {
  open: number;
  vel: number;
  want: number;
  hot: number;
  cleared: boolean;
  clearAt: number;
  clearR: number;
  click: Pt;
  land: number;
  flash: number;
  landed?: boolean;
  asleep?: boolean;
}

interface PaneRuntime {
  state: PaneState;
  i: number;
  name: string;
  note: PaneNote;
  order: number;
  pts: Pt[];
  c: Pt;
  dirs: Pt[];
  box: [number, number, number, number];
  uPoly: Float32Array;
  n: number;
  round: number;
  uCell: Float32Array;
  cn: number;
  c1: Float32Array;
  c2: Float32Array | null;
  shards: number;
}

interface ParticleBit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  l: number;
}

interface ProgramBundle {
  p: WebGLProgram;
  u: Record<string, WebGLUniformLocation | null>;
}

export interface Unit31Controller {
  pressPane: (index: number) => void;
  hoverPane: (index: number) => void;
  sealBackIn: () => void;
  destroy: () => void;
}

export interface Unit31Callbacks {
  onStatus: (text: string) => void;
  onModeChange: (mode: 'enter' | 'seal' | 'wall' | 'exit' | 'free') => void;
  onShowActions: (visible: boolean) => void;
  onPaneCleared: (index: number) => void;
  onResetPanes: () => void;
}

export async function mountUnit31(
  canvas: HTMLCanvasElement,
  callbacks: Unit31Callbacks,
): Promise<Unit31Controller | null> {
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    alpha: false,
    powerPreference: 'high-performance',
  });

  if (!gl) {
    document.body.style.background = '#1b1819 url(/assets/awake.webp) center/cover';
    return null;
  }

  let destroyed = false;
  let rafId = 0;

  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function compileProgram(vs: string, fs: string): ProgramBundle {
    const p = gl!.createProgram()!;
    for (const [type, src] of [
      [gl!.VERTEX_SHADER, vs],
      [gl!.FRAGMENT_SHADER, fs],
    ] as const) {
      const s = gl!.createShader(type)!;
      gl!.shaderSource(s, src);
      gl!.compileShader(s);
      if (!gl!.getShaderParameter(s, gl!.COMPILE_STATUS)) {
        throw new Error(gl!.getShaderInfoLog(s) || 'Shader compile failed');
      }
      gl!.attachShader(p, s);
    }
    gl!.bindAttribLocation(p, 0, 'aP');
    gl!.linkProgram(p);
    if (!gl!.getProgramParameter(p, gl!.LINK_STATUS)) {
      throw new Error(gl!.getProgramInfoLog(p) || 'Program link failed');
    }
    const u: Record<string, WebGLUniformLocation | null> = {};
    const count = gl!.getProgramParameter(p, gl!.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const info = gl!.getActiveUniform(p, i);
      if (!info) continue;
      const name = info.name.replace('[0]', '');
      u[name] = gl!.getUniformLocation(p, name);
    }
    return { p, u };
  }

  const BG = compileProgram(FULL_VS, BG_FS);
  const LEAD = compileProgram(LEAD_VS, LEAD_FS);
  const SHARD = compileProgram(SHARD_VS, SHARD_FS);
  const BIT = compileProgram(BIT_VS, BIT_FS);

  const quadVao = gl.createVertexArray()!;
  gl.bindVertexArray(quadVao);
  const quadBuf = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const bitVao = gl.createVertexArray()!;
  const bitBuf = gl.createBuffer()!;
  gl.bindVertexArray(bitVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, bitBuf);
  const bitLoc = gl.getAttribLocation(BIT.p, 'aB');
  gl.enableVertexAttribArray(bitLoc);
  gl.vertexAttribPointer(bitLoc, 4, gl.FLOAT, false, 0, 0);

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  function upload(unitIndex: number, src: TexImageSource, premul: boolean) {
    gl!.activeTexture(gl!.TEXTURE0 + unitIndex);
    gl!.pixelStorei(gl!.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premul);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA, gl!.RGBA, gl!.UNSIGNED_BYTE, src);
    gl!.generateMipmap(gl!.TEXTURE_2D);
  }

  function createTex(
    unitIndex: number,
    src: TexImageSource | null,
    opts: { premul?: boolean; wrap?: number } = {},
  ) {
    const premul = opts.premul ?? false;
    const wrap = opts.wrap ?? gl!.MIRRORED_REPEAT;
    const t = gl!.createTexture()!;
    gl!.activeTexture(gl!.TEXTURE0 + unitIndex);
    gl!.bindTexture(gl!.TEXTURE_2D, t);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_S, wrap);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_T, wrap);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.LINEAR_MIPMAP_LINEAR);
    if (src) upload(unitIndex, src, premul);
    return t;
  }

  const loadImage = async (src: string) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    return img;
  };

  // Layout state
  let quality = 1;
  let VW = 1600;
  let VH = 1000;
  let unit = 1;
  let ss = 1;
  let sx = 1;
  let sy = 1;
  let wide = true;
  let panes: PaneRuntime[] = [];

  const X = (x: number) => x * sx;
  const Y = (y: number) => y * sy;

  function insetPoly(pts: Pt[], ds: number[]): Pt[] {
    const n = pts.length;
    const L = pts.map((a, i) => {
      const b = pts[(i + 1) % n];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const l = Math.hypot(dx, dy);
      const nx = -dy / l;
      const ny = dx / l;
      return [nx, ny, nx * a[0] + ny * a[1] + ds[i]] as [number, number, number];
    });
    return L.map((b, i) => {
      const a = L[(i + n - 1) % n];
      const det = a[0] * b[1] - a[1] * b[0];
      return [(a[2] * b[1] - a[1] * b[2]) / det, (a[0] * b[2] - a[2] * b[0]) / det] as Pt;
    });
  }

  const padPts = (pts: Pt[], n: number) => {
    const o: number[] = [];
    for (let i = 0; i < n; i++) {
      const pt = pts[i] || pts[pts.length - 1];
      o.push(pt[0], pt[1]);
    }
    return new Float32Array(o);
  };

  const crossSide = (c: Pt[], p: Pt) => {
    let b = Infinity;
    let s = 1;
    for (let i = 0; i < c.length - 1; i++) {
      const ex = c[i + 1][0] - c[i][0];
      const ey = c[i + 1][1] - c[i][1];
      const wx = p[0] - c[i][0];
      const wy = p[1] - c[i][1];
      const h = clamp(
        (wx * ex + wy * ey) / (ex * ex + ey * ey),
        i ? 0 : -9,
        i === c.length - 2 ? 9 : 1,
      );
      const d = (wx - ex * h) ** 2 + (wy - ey * h) ** 2;
      if (d < b) {
        b = d;
        s = Math.sign(ex * wy - ey * wx);
      }
    }
    return s;
  };

  // Print layer (2D canvases uploaded as textures)
  const mk = () => document.createElement('canvas');
  const ui = mk();
  const wordBig = mk();
  const wc = mk();
  const tiny = mk();
  const g = ui.getContext('2d')!;
  let uiKey = '';

  const mono = (ctx: CanvasRenderingContext2D, px = 16.8) => {
    ctx.font = `500 ${px}px ${MONO}`;
    ctx.textBaseline = 'middle';
  };

  function star(ctx: CanvasRenderingContext2D, x: number, y: number, r = 10) {
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 4;
      const c = Math.cos(a) * r;
      const s = Math.sin(a) * r;
      ctx.moveTo(x - c, y - s);
      ctx.lineTo(x + c, y + s);
    }
    ctx.stroke();
  }

  function plus(ctx: CanvasRenderingContext2D, x: number, y: number, r = 14) {
    ctx.beginPath();
    ctx.moveTo(x - r, y);
    ctx.lineTo(x + r, y);
    ctx.moveTo(x, y - r);
    ctx.lineTo(x, y + r);
    ctx.stroke();
  }

  const track = (ctx: CanvasRenderingContext2D, v: number) => {
    if ('letterSpacing' in ctx) {
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${v}px`;
    }
  };

  function fitWord(ctx: CanvasRenderingContext2D, word: string) {
    const px = Math.min(197, wide ? (VW - 670) / 4.585 : (VW - 60) / (word.length * 0.655));
    ctx.font = `500 ${px}px ${DISPLAY}`;
    track(ctx, -px * 0.012);
    return px;
  }

  function drawWord(word: string, level: (i: number, n: number) => number) {
    const px = fitWord(g, word);
    const base = VH - 42;
    const x0 = wide ? 42 : 28;
    const H = Math.ceil(px * 0.82);
    const top = base - px * 0.76;
    let x = x0;
    [...word].forEach((ch, i) => {
      const adv =
        g.measureText(word.slice(0, i + 1)).width - g.measureText(word.slice(0, i)).width;
      const l = level(i, word.length);
      const cell = [0, 5, 8, 11, 15, 22, 34][Math.round(clamp(l) * 6)];
      const cw = Math.ceil(px * 0.98);
      g.fillStyle = INK;
      g.textBaseline = 'alphabetic';
      if (!cell) {
        g.fillText(ch, x, base);
      } else {
        const nx = Math.ceil(cw / cell);
        const ny = Math.ceil(H / cell);
        tiny.width = nx;
        tiny.height = ny;
        wc.width = nx * 6;
        wc.height = ny * 6;
        const wctx = wc.getContext('2d')!;
        wctx.scale(6 / cell, 6 / cell);
        wctx.font = g.font;
        wctx.fillStyle = INK;
        wctx.fillText(ch, 2, px * 0.76);
        const tctx = tiny.getContext('2d')!;
        tctx.imageSmoothingQuality = 'high';
        tctx.drawImage(wc, 0, 0, nx, ny);
        g.imageSmoothingEnabled = false;
        g.drawImage(tiny, x - 2, top, nx * cell, ny * cell);
        g.imageSmoothingEnabled = true;
      }
      x += adv;
    });
    track(g, 0);
  }

  function beginUI() {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, ui.width, ui.height);
    g.setTransform(ss, 0, 0, ss, 0, 0);
    g.fillStyle = g.strokeStyle = INK;
    g.lineWidth = 1.5;
    g.textAlign = 'left';
  }

  let mode: 'enter' | 'seal' | 'wall' | 'exit' | 'free' = 'enter';
  let t0 = 0;
  let shown = 12;
  let startAt = 0;
  let seconds = 0;
  let bits: ParticleBit[] = [];
  let hover = -1;
  let resealAt = 0;
  const mouse: Pt = [0, 0];
  let mouseT: Pt = [0, 0];
  let wordLastAwake: boolean | undefined;
  let wordChangedAt = -9;

  const T = calm
    ? { fly: 0.01, stagger: 0, hold: 0.3, seal: 0.5, out: 0.01 }
    : { fly: 0.5, stagger: 0.055, hold: 0.28, seal: 1.15, out: 0.75 };
  const enterEnd = () => T.fly + T.stagger * 11;

  const noteOn = (p: PaneRuntime) => mode === 'enter' || mode === 'exit' || !p.state.asleep;

  function wordState(now: number) {
    const awakeWord = shown >= 5 || mode === 'enter' || mode === 'exit';
    if (awakeWord !== wordLastAwake) {
      if (wordLastAwake !== undefined) wordChangedAt = now;
      wordLastAwake = awakeWord;
    }
    const k = clamp(1 - (now - wordChangedAt) / 0.5);
    const e =
      mode === 'wall' || mode === 'seal' ? (shown <= 4 ? shown / 4 : (12 - shown) / 5) : 0;
    const jit = shown === 0 && mode === 'wall' ? Math.floor(now * 1.3) : 0;
    const lv = (i: number, n: number) => {
      const r = i / (n - 1);
      return Math.max(
        k,
        clamp(e * 1.7 - (1 - r) * 0.75) * 0.62,
        jit && i > n - 4 && rnd(jit * 7 + i) > 0.62 ? 0.2 : 0,
      );
    };
    return {
      word: awakeWord ? 'ALIVE' : 'FROZEN',
      level: lv,
      key: [awakeWord, Math.round(k * 8), Math.round(e * 20), jit].join('_'),
    };
  }

  function drawWall(now: number) {
    const type = (p: PaneRuntime) =>
      mode === 'wall' && p.state.clearAt >= 0 ? Math.floor((now - p.state.clearAt - 0.35) * 38) : 99;
    const lv = wordState(now);
    const key = [
      'w',
      shown,
      lv.key,
      ...panes.map((p) => (p.note && noteOn(p) ? clamp(type(p), 0, 30) : -1)),
    ].join();
    if (key === uiKey) return;
    uiKey = key;
    beginUI();
    mono(g);
    g.fillText('SECTOR_09', wide ? 50 : 30, 45);

    const lines: [number, number, string, number?][] = [
      [1220, 51, 'Found sealed in a wall.'],
      [1198, 74, 'Suit intact.'],
      [1175, 97, 'Nobody listed missing.'],
      [1155, 143, 'Something is growing', 1],
      [1106, 166, 'under the collar.'],
      [1060, 211, 'Press a pane.'],
    ];

    if (!wide) {
      ['Found sealed', 'in a wall.', 'Suit intact.', 'Nobody listed', 'missing.', '', 'Press a pane.'].forEach(
        (t, i) => g.fillText(t, 446, VH * 0.727 + i * 23),
      );
    } else {
      for (const [x, y, t, s] of lines) {
        const w = g.measureText(t).width;
        const xx = Math.min(X(x), VW - w - 34);
        const yy = y * Math.max(1, sy);
        if (s) star(g, xx - 18, yy, 9);
        g.fillText(t, xx, yy);
      }
    }

    for (const [x, y] of CROSSES) plus(g, X(x), Y(y));

    for (const p of panes) {
      if (p.note && noteOn(p)) {
        const [x, y, a, b] = p.note;
        const n = type(p);
        if (n <= 0) continue;
        const off = Math.max(0, x + 24 + Math.max(a.length, b.length) * 10.2 - 1570);
        const px =
          Math.min(X(x) - off, VW - b.length * 10.3 - 50) - (!wide && p.name === 'shell' ? 26 : 0);
        const py = Y(y);
        star(g, px, py);
        g.fillText(a.slice(0, n), px + 22, py);
        g.fillText(b.slice(0, Math.max(0, n - a.length)), px + 22, py + 22);
      }
    }

    const cy = Y(470);
    const cx = wide ? 50 : 30;
    mono(g, 74);
    g.fillText(String(shown).padStart(2, '0'), cx - 3, cy + 2);
    mono(g);
    if (wide) g.fillText('/12', cx + 108, cy + 22);
    g.fillRect(cx, cy + 50, wide ? 138 : 92, 1.5);
    g.fillText(wide ? 'panes clear' : '/12 clear', cx, cy + 70);

    if (wide) {
      const nx = VW - 600;
      star(g, nx + 11, VH - 48);
      (
        [
          ['The wall', 29],
          ['The suit', 163],
          ['The growth', 297],
          ['Commission', 453],
        ] as [string, number][]
      ).forEach(([t, x]) => g.fillText(t, nx + x, VH - 48));
    }

    drawWord(lv.word, lv.level);
    upload(4, ui, true);
  }

  function drawBigWord() {
    const c = wordBig.getContext('2d')!;
    c.setTransform(ss, 0, 0, ss, 0, 0);
    c.clearRect(0, 0, VW, VH);
    c.fillStyle = '#f3eee2';
    c.textBaseline = 'alphabetic';
    if (wide) {
      const px = 293 * Math.min(1, VW / 1600);
      const y = Y(397) + px * 0.352;
      const s = Math.max(VW / 1600, VH / 1000) * 268;
      c.font = `500 ${px}px ${DISPLAY}`;
      track(c, -px * 0.035);
      const m = X(60);
      const left = Math.min(m, VW / 2 - s - c.measureText('AL').width + 80);
      c.fillText('AL', left, y);
      c.fillText('VE', VW - Math.min(m + 6, left + 6) - c.measureText('VE').width, y);
      c.textAlign = 'center';
      c.fillText('I', VW / 2, y);
      c.textAlign = 'left';
    } else {
      const px = (VW - 40) / 3.15;
      c.font = `500 ${px}px ${DISPLAY}`;
      track(c, -px * 0.03);
      c.fillText('ALIVE', 22, VH * 0.2);
    }
    track(c, 0);
  }

  function drawHud() {
    const key = 'h' + seconds;
    if (key === uiKey) return;
    uiKey = key;
    beginUI();
    mono(g);

    const mx = wide ? 43 : 28;
    const my = 42;
    const mw = 149;
    const mh = 91;
    g.strokeRect(mx, my, mw, mh);
    g.beginPath();
    for (const e of [
      't1 A',
      'A l1',
      't2 B',
      'A B',
      'B D',
      'D C',
      'C t3',
      'C E',
      'E H',
      'D F',
      'F G',
      'G E',
      'G I',
      'I H',
      'I r2',
      'B J',
      'J l2',
      'J K',
      'K F',
      'K b1',
      'G b2',
    ]) {
      const [a, b] = e.split(' ').map((k) => N[k]);
      g.moveTo(mx + (a[0] / 1600) * mw, my + (a[1] / 1000) * mh);
      g.lineTo(mx + (b[0] / 1600) * mw, my + (b[1] / 1000) * mh);
    }
    g.stroke();
    g.fillText('12/12', mx + 167, 52);
    g.fillText('panes clear', mx + 167, 76);

    const bx = VW - (wide ? 142 : 70);
    const by = 88;
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const r = i % 3 ? 38 : 44;
      g.beginPath();
      g.moveTo(bx + c * 10, by + s * 10);
      g.lineTo(bx + c * r, by + s * r);
      g.stroke();
      g.beginPath();
      g.arc(bx + c * r, by + s * r, 2.8, 0, 7);
      g.fill();
    }

    if (wide) {
      g.save();
      g.translate(VW - 34, 42);
      g.rotate(Math.PI / 2);
      mono(g, 15);
      g.fillText('SECTOR_09', 0, 0);
      g.fillText('FORMERLY FROZEN', 112, 0);
      g.restore();
      mono(g);
      plus(g, X(211), Y(211));
      plus(g, X(1390), Y(211));

      const s = Math.max(sx, sy);
      const P = (x: number, y: number): Pt => [(x - 800) * s + VW / 2, (y - 500) * s + VH / 2];
      const lead = (...pts: Pt[]) => {
        g.beginPath();
        pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
        g.stroke();
      };

      let [x, y] = P(1015, 91);
      lead(P(945, 131), [x - 36, y], [x - 20, y]);
      g.beginPath();
      const arcPt = P(919, 155);
      g.arc(arcPt[0], arcPt[1], 5, 0, 7);
      g.stroke();
      star(g, x, y);
      g.fillText('shell', x + 22, y);
      g.fillText('no longer white', x + 22, y + 23);

      [x, y] = P(210, 634);
      const cx = x + 380;
      x = Math.max(x, 52);
      if (cx > x + 200) lead([x + 190, y - 2], [cx, y - 2]);
      g.strokeRect(cx + 13, y - 21, 9, 9);
      star(g, x, y);
      g.fillText('collar', x + 22, y);
      g.fillText('where it began', x + 22, y + 23);

      [x, y] = P(1302, 682);
      x = Math.min(x, VW - 130);
      lead([x - 22, y], P(1238, 628));
      star(g, x, y);
      g.fillText('wall', x + 22, y);
      g.fillText('losing', x + 22, y + 23);
    }

    const lx = wide ? 42 : 28;
    const up = wide ? 0 : 90;
    const msg = `You had him out in ${seconds} second${seconds === 1 ? '' : 's'}`;
    g.fillText(msg, lx, VH - 253 - up);
    if (wide) g.fillRect(lx + g.measureText(msg).width + 22, VH - 255, 100, 1.5);
    g.font = `500 100px ${DISPLAY}`;
    g.textBaseline = 'alphabetic';
    track(g, -4.4);
    g.fillText('Good', lx - 4, VH - 141 - up);
    g.fillText('morning.', lx - 4, VH - 50 - up);
    track(g, 0);
    upload(4, ui, true);
  }

  function layout() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(2.7e6 / (w * h))) * quality;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    wide = w / h > 1;
    unit = wide ? h / 1000 : w / 640;
    if (wide && w / unit < 1320) unit = w / 1320;
    VW = w / unit;
    VH = h / unit;
    sx = VW / 1600;
    sy = VH / 1000;
    ss = clamp(unit * Math.min(window.devicePixelRatio || 1, 2), 0.8, 1.6);
    document.documentElement.style.setProperty('--u', `${unit}px`);

    const edge = (a: Pt, b: Pt) =>
      (a[0] === b[0] && (a[0] === 0 || a[0] === 1600)) ||
      (a[1] === b[1] && (a[1] === 0 || a[1] === 1000));
    const round = wide ? 21 : 13;
    const old = panes;

    panes = PANE_TUPLES.map(([name, keys, cracks, note, order], i) => {
      const raw = keys.split(' ').map((k) => N[k]);
      const pts = raw.map(([x, y]): Pt => [X(x), Y(y)]);
      const inset = insetPoly(
        pts,
        raw.map((a, j) => (edge(a, raw[(j + 1) % raw.length]) ? 17 : 6) + round),
      );
      const cs = cracks.map((c) => c.map(([x, y]): Pt => [X(x), Y(y)]));
      if (cs[1] && crossSide(cs[0], cs[1][1]) < 0) cs[0].reverse();
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const c: Pt = [xs.reduce((a, b) => a + b) / xs.length, ys.reduce((a, b) => a + b) / ys.length];
      const normal = (c0: Pt[]): Pt => {
        const a = c0[0];
        const b = c0[c0.length - 1];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
      };
      const n1 = normal(cs[0]);
      const n2: Pt = cs[1] ? normal(cs[1]) : [0, 0];
      const dirs: Pt[] = cs[1]
        ? [
            [-n1[0], -n1[1]],
            [(n1[0] - n2[0]) * 0.3, (n1[1] - n2[1]) * 0.3],
            [n2[0], n2[1]],
          ]
        : [[-n1[0], -n1[1]], n1];

      const defaultState: PaneState = {
        open: 0,
        vel: 0,
        want: 0,
        hot: 0,
        cleared: false,
        clearAt: -1,
        clearR: -400,
        click: [0, 0],
        land: 0,
        flash: 0,
      };

      return {
        state: old[i] ? old[i].state : defaultState,
        i,
        name,
        note,
        order,
        pts,
        c,
        dirs,
        box: [Math.min(...xs) - 4, Math.min(...ys) - 4, Math.max(...xs) + 4, Math.max(...ys) + 4],
        uPoly: padPts(inset, 6),
        n: inset.length,
        round,
        uCell: padPts(pts, 6),
        cn: pts.length,
        c1: padPts(cs[0], 4),
        c2: cs[1] ? padPts(cs[1], 4) : null,
        shards: cs[1] ? 3 : 2,
      };
    });

    for (const c of [ui, wordBig]) {
      c.width = Math.round(VW * ss);
      c.height = Math.round(VH * ss);
    }
    drawBigWord();
    uiKey = '';
  }

  function setMode(m: 'enter' | 'seal' | 'wall' | 'exit' | 'free', now: number) {
    mode = m;
    t0 = now;
    if (m === 'enter') {
      shown = 12;
      for (const p of panes) {
        Object.assign(p.state, {
          cleared: false,
          clearAt: -1,
          clearR: -400,
          open: 0,
          vel: 0,
          want: 0,
          land: 0,
          flash: 0,
          landed: false,
        });
      }
      wordLastAwake = undefined;
    }
    if (m === 'wall') {
      shown = 0;
      startAt = 0;
      callbacks.onStatus('Frozen. 0 of 12 panes clear.');
    }
    if (m === 'exit') {
      seconds = Math.max(1, Math.round(now - startAt));
    }
    if (m === 'free') {
      callbacks.onStatus(`Alive. You had him out in ${seconds} seconds. Good morning.`);
    }
    callbacks.onModeChange(m);
  }

  function press(i: number, atPt: Pt, now: number) {
    if (mode !== 'wall' || i < 0 || !panes[i]) return;
    const p = panes[i];
    const s = p.state;
    if (s.cleared) return;
    if (!shown) startAt = now;
    s.cleared = true;
    s.clearAt = now;
    s.click = atPt;
    s.vel += 16;
    shown++;
    callbacks.onPaneCleared(i);
    callbacks.onStatus(`${shown} of 12 panes clear.`);
    for (let k = 0; k < 16; k++) {
      const a = rnd(k + now) * 6.28;
      const v = 60 + 260 * rnd(k * 3 + now);
      bits.push({
        x: atPt[0],
        y: atPt[1],
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - 120,
        r: 3 + 8 * rnd(k * 5 + now),
        l: 1,
      });
    }
  }

  function hit(x: number, y: number) {
    for (const p of panes) {
      let c = false;
      for (let i = 0, j = p.pts.length - 1; i < p.pts.length; j = i++) {
        const [xi, yi] = p.pts[i];
        const [xj, yj] = p.pts[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
      }
      if (c) return p.i;
    }
    return -1;
  }

  const clock = () => performance.now() / 1000;
  const toVirtual = (e: PointerEvent): Pt => [e.clientX / unit, e.clientY / unit];

  const onPointerMove = (e: PointerEvent) => {
    mouseT = [(e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1];
    hover = e.target === canvas && e.pointerType !== 'touch' ? hit(...toVirtual(e)) : -1;
  };
  const onPointerLeave = () => {
    hover = -1;
  };
  const onPointerDown = (e: PointerEvent) => {
    const p = toVirtual(e);
    press(hit(...p), p, clock());
  };

  window.addEventListener('pointermove', onPointerMove);
  document.documentElement.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('pointerdown', onPointerDown);

  const M = new Float32Array(16);
  function matrix(cx: number, cy: number, tx: number, ty: number, tz: number, rx: number, ry: number, rz: number) {
    const a = Math.cos(rx);
    const b = Math.sin(rx);
    const c = Math.cos(ry);
    const d = Math.sin(ry);
    const e = Math.cos(rz);
    const f = Math.sin(rz);
    const m = [
      c * e,
      c * f,
      -d,
      b * d * e - a * f,
      b * d * f + a * e,
      b * c,
      a * d * e + b * f,
      a * d * f - b * e,
      a * c,
    ];
    M.set([
      m[0],
      m[1],
      m[2],
      0,
      m[3],
      m[4],
      m[5],
      0,
      m[6],
      m[7],
      m[8],
      0,
      cx + tx - m[0] * cx - m[3] * cy,
      cy + ty - m[1] * cx - m[4] * cy,
      tz - m[2] * cx - m[5] * cy,
      1,
    ]);
    return M;
  }

  function pose(p: PaneRuntime, k: number, t: number): [number, number, number, number, number, number] {
    const s = p.state;
    const R = (j: number) => rnd(p.i * 13 + k * 5 + j) - 0.5;
    const d = p.dirs[k];
    const o = s.open;
    const lift = s.hot * (s.cleared ? 2.5 : 0);

    let tx = d[0] * o * 5 + R(1) * o * 6 + mouse[0] * lift;
    let ty = d[1] * o * 5 + R(2) * o * 20 + mouse[1] * lift;
    let tz = o * 14 * (R(3) + 0.3);
    let rx = o * R(4) * 0.07;
    let ry = o * R(5) * 0.08;
    let rz = o * R(6) * 0.018;

    let ox = p.c[0] - VW / 2;
    let oy = p.c[1] - VH / 2;
    const l = Math.hypot(ox, oy) || 1;
    ox /= l;
    oy /= l;

    if (mode === 'enter') {
      const q = 1 - outCubic(span(t, p.order * T.stagger, p.order * T.stagger + T.fly));
      const Q = (j: number) => rnd(p.i * 13 + j) - 0.5;
      tx += ox * q * (l * 0.5 + 520);
      ty += oy * q * (l * 0.5 + 420) + q * 60;
      tz += q * 420;
      rx += q * Q(4) * 2.4 - q * oy * 0.7;
      ry += q * Q(5) * 2.6 + q * ox * 0.8;
      rz += q * Q(6) * 1.1;
    } else if (mode === 'exit') {
      const del = (l > VW * 0.3 ? 0 : 0.13) + rnd(p.i + 40) * 0.1;
      const q = clamp((t - del) / T.out, 0, 1.4);
      const e = q * 0.35 + inQuad(q) * 1.1;
      tx += (ox * 760 + R(1) * 420) * e;
      ty += (oy * 420 + R(2) * 260) * e + 620 * q * q;
      tz += (380 + 500 * R(3)) * e;
      rx += R(4) * 5 * e;
      ry += R(5) * 5.4 * e;
      rz += R(6) * 2.2 * e;
    }
    return [tx, ty, tz, rx, ry, rz];
  }

  let last = 0;
  let slow = 0.016;
  let actionsShown = false;

  const relayout = () => {
    if (destroyed) return;
    layout();
    upload(3, wordBig, true);
  };

  function frame() {
    if (destroyed) return;
    const now = clock();
    const dt = Math.min(0.05, now - last);
    last = now;
    let t = now - t0;

    if (mode === 'enter' && t > enterEnd() + T.hold) {
      setMode('seal', now);
      t = 0;
    }
    if (mode === 'seal') {
      const r = span(t, 0.1, T.seal * 0.55);
      shown = Math.round(12 * (1 - r));
      if (t > T.seal) {
        setMode('wall', now);
        t = 0;
      }
    }
    if (mode === 'wall' && shown === 12 && panes.every((p) => now - p.state.clearAt > 0.75)) {
      setMode('exit', now);
      t = 0;
    }
    if (mode === 'exit' && t > T.out + 0.45) {
      setMode('free', now);
      t = 0;
    }
    if (mode === 'free' && resealAt && now - resealAt > 0.55) {
      resealAt = 0;
      setMode('enter', now);
      t = 0;
    }

    const ez = calm ? 1 : 1 - Math.exp(-dt * 5);
    if (!calm) {
      mouse[0] += (mouseT[0] - mouse[0]) * ez;
      mouse[1] += (mouseT[1] - mouse[1]) * ez;
    }

    const reach = Math.hypot(VW, VH) * 0.62;
    const open =
      mode === 'free'
        ? 1
        : mode === 'exit'
          ? inOut(span(t, 0.1, T.out + 0.4))
          : mode === 'enter'
            ? 1 - inOut(span(t, 0, enterEnd()))
            : 0;
    const zoom = 0.955 + 0.075 * open + 0.004 * Math.sin(now * 0.35);
    const back = resealAt ? now - resealAt : 0;
    const wordOn =
      mode === 'exit'
        ? span(t, T.out * 0.75, T.out + 0.3)
        : mode === 'free'
          ? 1 - span(back, 0.12, 0.42)
          : 0;
    const steps = [58, 44, 30, 20, 13, 8, 5, 1];
    const wp =
      mode === 'exit'
        ? steps[Math.min(4, Math.floor(span(t, T.out * 0.75, T.out + 0.45) * 5))]
        : mode === 'free'
          ? back
            ? steps[Math.max(0, 4 - Math.floor(back * 12))]
            : steps[Math.min(7, 4 + Math.floor(t * 9))]
          : 1;
    const hud = mode === 'free' ? (back ? 1 - span(back, 0, 0.28) : span(t, 0.3, 0.95)) : 0;

    if (mode === 'free' && t > 0.7 && !resealAt && !actionsShown) {
      actionsShown = true;
      callbacks.onShowActions(true);
    }

    const sealR =
      mode === 'seal'
        ? reach * 1.25 * (1 - inOut(span(t, 0, T.seal))) - 260 * span(t, 0, T.seal)
        : mode === 'wall'
          ? -400
          : 1e5;

    for (const p of panes) {
      const s = p.state;
      const h = hover === p.i && mode === 'wall';
      s.asleep =
        mode === 'wall'
          ? !s.cleared
          : mode === 'seal'
            ? Math.hypot(p.c[0] - VW / 2, p.c[1] - VH / 2) > sealR
            : false;
      s.hot += ((h ? 1 : 0) - s.hot) * Math.min(1, dt * 12);
      const since = s.clearAt >= 0 ? now - s.clearAt : 0;
      s.want = s.cleared ? (since < 0.38 ? 1.5 : 0) : h ? 1 : 0;
      s.vel += ((s.want - s.open) * 190 - s.vel * 19) * dt;
      s.open = calm ? 0 : Math.max(0, s.open + s.vel * dt);
      if (!s.want && s.open < 0.004 && Math.abs(s.vel) < 0.05) s.open = s.vel = 0;
      s.clearR = s.cleared
        ? -160 + 1150 * Math.max(1, VH / 1000) * inOut(span(since, 0.04, 0.85)) ** 1.15
        : -400;
      if (mode === 'enter') {
        const e = p.order * T.stagger + T.fly * 0.72;
        if (t > e && !s.landed) {
          s.landed = true;
          s.flash = calm ? 0 : 1;
        }
        s.land = span(t, e, e + 0.16);
      } else {
        s.land = mode === 'exit' ? 1 - span(t, 0, 0.16) : mode === 'free' ? 0 : 1;
      }
      s.flash *= Math.exp(-dt * 5.5);
    }

    canvas.classList.toggle('hot', mode === 'wall' && hover >= 0 && !panes[hover]?.state.cleared);

    if (mode === 'free') drawHud();
    else drawWall(now);

    gl!.viewport(0, 0, canvas.width, canvas.height);

    const bindShared = (P: ProgramBundle) => {
      gl!.useProgram(P.p);
      const u = P.u;
      gl!.uniform2f(u.uV, VW, VH);
      gl!.uniform2f(u.uRes, canvas.width, canvas.height);
      gl!.uniform1f(u.uTime, calm ? 0 : now % 1000);
      gl!.uniform2f(u.uMouse, mouse[0], mouse[1]);
      gl!.uniform1f(u.uZoom, zoom);
      gl!.uniform1f(u.uWordOn, wordOn);
      gl!.uniform1f(u.uWordPix, wp);
      gl!.uniform1f(u.uGlitch, mode === 'free' && !calm && t > 2 ? 1 : 0);
      gl!.uniform1f(u.uHud, hud);
      gl!.uniform1i(u.uAwake, 0);
      gl!.uniform1i(u.uDormant, 1);
      gl!.uniform1i(u.uMask, 2);
      gl!.uniform1i(u.uWord, 3);
      gl!.uniform1i(u.uUI, 4);
      return u;
    };

    gl!.bindVertexArray(quadVao);
    if (mode !== 'wall' && mode !== 'seal') {
      bindShared(BG);
      gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    }

    if (mode !== 'free') {
      const aa = 0.75 / (canvas.width / VW);
      gl!.useProgram(LEAD.p);
      let u = LEAD.u;
      gl!.uniform2f(u.uV, VW, VH);
      gl!.uniform1f(u.uAA, aa);
      for (const p of panes) {
        if (p.state.land > 0) {
          gl!.uniform4f(u.uBox, ...p.box);
          gl!.uniform1f(u.uLand, p.state.land);
          gl!.uniform2fv(u.uPoly, p.uPoly);
          gl!.uniform1i(u.uN, p.n);
          gl!.uniform1f(u.uRound, p.round);
          gl!.uniform2fv(u.uCell, p.uCell);
          gl!.uniform1i(u.uCN, p.cn);
          gl!.drawArrays(gl!.TRIANGLE_STRIP, 0, 4);
        }
      }

      u = bindShared(SHARD);
      gl!.uniform1f(u.uAA, aa);
      gl!.uniform1f(u.uSealR, sealR);
      const list = [...panes].sort((a, b) => a.state.open - b.state.open);
      for (const p of list) {
        const s = p.state;
        gl!.uniform4f(u.uBox, ...p.box);
        gl!.uniform2fv(u.uPoly, p.uPoly);
        gl!.uniform1i(u.uN, p.n);
        gl!.uniform1f(u.uRound, p.round);
        gl!.uniform2fv(u.uC1, p.c1);
        gl!.uniform2fv(u.uC2, p.c2 || p.c1);
        gl!.uniform1i(u.uHas2, p.c2 ? 1 : 0);
        gl!.uniform1f(u.uOpen, mode === 'exit' ? 1 : s.open);
        gl!.uniform1f(u.uFlash, s.flash);
        gl!.uniform1f(u.uClearR, mode === 'wall' ? s.clearR : mode === 'exit' ? 1e5 : -400);
        gl!.uniform2f(u.uClick, s.click[0], s.click[1]);
        gl!.uniform1f(u.uHot, s.hot);
        gl!.uniform1f(u.uLand, s.land);
        const whole = mode !== 'exit' && s.open < 0.002;
        for (let k = 0; k < (whole ? 1 : p.shards); k++) {
          const q = pose(p, k, t);
          gl!.uniform1i(u.uShard, whole ? 3 : k);
          gl!.uniform2f(u.uTilt, clamp(q[4], -1, 1) * 46, clamp(q[3], -1, 1) * -46);
          gl!.uniformMatrix4fv(u.uM, false, matrix(p.c[0], p.c[1], ...q));
          gl!.drawArrays(gl!.TRIANGLE_STRIP, 0, 4);
        }
      }
    }

    if (bits.length) {
      bits = bits.filter((b) => (b.l -= dt * 1.1) > 0);
      const d: number[] = [];
      for (const b of bits) {
        b.vy += 900 * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        d.push(b.x, b.y, b.r, Math.min(1, b.l * 1.5));
      }
      gl!.useProgram(BIT.p);
      gl!.bindVertexArray(bitVao);
      gl!.bindBuffer(gl!.ARRAY_BUFFER, bitBuf);
      gl!.bufferData(gl!.ARRAY_BUFFER, new Float32Array(d), gl!.STREAM_DRAW);
      gl!.uniform2f(BIT.u.uV, VW, VH);
      gl!.uniform1f(BIT.u.uPx, canvas.width / VW);
      gl!.drawArrays(gl!.POINTS, 0, bits.length);
    }

    if (dt < 0.05 && mode === 'wall') {
      slow = slow * 0.97 + dt * 0.03;
      if (slow > 0.024 && quality > 0.5) {
        quality *= 0.8;
        slow = 0.016;
        relayout();
      }
    }

    rafId = requestAnimationFrame(frame);
  }

  // Boot: load the 3 exact WebP plates and fonts concurrently
  const [awakeImg, dormantImg, maskImg] = await Promise.all([
    loadImage('/assets/awake.webp'),
    loadImage('/assets/dormant.webp'),
    loadImage('/assets/mask.webp'),
    Promise.race([
      Promise.all([
        document.fonts.load('500 100px "Host Grotesk"'),
        document.fonts.load('500 17px "Kode Mono"'),
      ]),
      new Promise((r) => setTimeout(r, 3000)),
    ]).catch(() => {}),
  ]);

  if (destroyed) return null;

  createTex(0, awakeImg);
  createTex(1, dormantImg);
  createTex(2, maskImg);
  createTex(3, null, { wrap: gl.CLAMP_TO_EDGE });
  createTex(4, null, { wrap: gl.CLAMP_TO_EDGE });

  const onContextLost = (e: Event) => e.preventDefault();
  const onContextRestored = () => window.location.reload();

  relayout();
  window.addEventListener('resize', relayout);
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);
  document.fonts.addEventListener?.('loadingdone', relayout);

  last = clock();
  setMode('enter', last);
  rafId = requestAnimationFrame(frame);

  return {
    pressPane: (index: number) => {
      if (panes[index]) press(index, panes[index].c, clock());
    },
    hoverPane: (index: number) => {
      hover = index;
    },
    sealBackIn: () => {
      if (mode === 'free' && !resealAt) {
        resealAt = clock();
        actionsShown = false;
        callbacks.onShowActions(false);
        callbacks.onResetPanes();
      }
    },
    destroy: () => {
      destroyed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', relayout);
      window.removeEventListener('pointermove', onPointerMove);
      document.documentElement.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      document.fonts.removeEventListener?.('loadingdone', relayout);
    },
  };
}
