// The ink drop's WebGL layer: a small stable-fluids solver on half-float textures (dye at half the
// CSS box, velocity/pressure at a quarter) and one display pass that prints the pigment onto the
// colophon's paper. Programs compile without blocking (KHR_parallel_shader_compile, polled every
// 60 ms, as hero/sea/sea-renderer.js does). Plain WebGL1-safe code; WebGL2 is used when present.
// Browser-only glue (verified in Chromium, not jsdom). After Volcomix/ink-drop and
// MarinovM03/suminagashi (MIT).

import { INK, bloomStepRadius, dropEddies, gridSize } from './ink-math.js';
import * as SRC from './ink-shaders.js';

// --color-sumi #121318 and --color-wash #2a4c8c, 0–1.
const SUMI = [18 / 255, 19 / 255, 24 / 255];
const WASH = [42 / 255, 76 / 255, 140 / 255];
// The darkest the ink may print (soft cap): a dense core reads as sumi, and it dries in seconds.
const MAX_COVER = 0.66;
const CONTEXT = {
  alpha: true,
  premultipliedAlpha: true,
  antialias: false,
  depth: false,
  stencil: false,
  powerPreference: 'low-power',
  // a software rasteriser is a low-power device: print the still bloom instead
  failIfMajorPerformanceCaveat: true,
};
const MAX_DPR = 1.25;
const PIXEL_BUDGET = 2_000_000;
const COMPILE_TIMEOUT_MS = 8000;
const POLL_MS = 60;
const BLOOM_LIFE = 5; // a bloom stops giving ink after 5 τ
const EDDY_SIGMA2 = 0.02 ** 2;
const STROKE_SIGMA2 = 0.014 ** 2;
const STROKE_INK = 0.55;
const STROKE_PUSH = 0.6;
const MAX_STROKE_SPEED = 3;
const VORTICITY = 40;
const PRESSURE_WARM = 0.8;

const PASSES = ['SPLAT', 'BLOOM', 'ADVECT', 'CURL', 'VORTICITY', 'DIVERGENCE', 'PRESSURE', 'GRADIENT', 'SCALE', 'DISPLAY'];

/** Half-float render targets, or null when this GPU cannot render to and filter them. */
function halfFloat(gl, isGL2) {
  if (isGL2) {
    if (!gl.getExtension('EXT_color_buffer_half_float') && !gl.getExtension('EXT_color_buffer_float')) return null;
    return { internal: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT };
  }
  const half = gl.getExtension('OES_texture_half_float');
  if (!half || !gl.getExtension('OES_texture_half_float_linear')) return null;
  gl.getExtension('EXT_color_buffer_half_float');
  return { internal: gl.RGBA, format: gl.RGBA, type: half.HALF_FLOAT_OES };
}

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return shader;
}

/** Resolves once every program is linked; polls without blocking when the driver allows it. */
function whenCompiled(gl, programs, win) {
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  if (!parallel) return Promise.resolve();
  const started = win.performance.now();
  return new Promise((resolve, reject) => {
    const poll = () => {
      if (gl.isContextLost()) reject(new Error('WebGL context lost while compiling'));
      else if (programs.every((p) => gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR))) resolve();
      else if (win.performance.now() - started > COMPILE_TIMEOUT_MS) resolve();
      else win.setTimeout(poll, POLL_MS);
    };
    win.setTimeout(poll, POLL_MS);
  });
}

async function buildPrograms(gl, win) {
  const vertex = compile(gl, gl.VERTEX_SHADER, SRC.VERTEX);
  const built = PASSES.map((name) => {
    const fragment = compile(gl, gl.FRAGMENT_SHADER, SRC[name]);
    const program = gl.createProgram();
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.bindAttribLocation(program, 0, 'position');
    gl.linkProgram(program);
    return { name, program, fragment };
  });
  await whenCompiled(gl, built.map((b) => b.program), win);
  const broken = built.find((b) => !gl.getProgramParameter(b.program, gl.LINK_STATUS));
  if (broken) {
    const log = gl.getProgramInfoLog(broken.program) || gl.getShaderInfoLog(broken.fragment) || gl.getShaderInfoLog(vertex);
    throw new Error(`ink drop shader "${broken.name}" failed: ${log || 'unknown error'}`);
  }
  built.forEach((b) => gl.deleteShader(b.fragment));
  gl.deleteShader(vertex);
  return Object.fromEntries(built.map(({ name, program }) => [name, { program, at: new Map() }]));
}

function createTarget(gl, fmt, width, height) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, fmt.internal, width, height, 0, fmt.format, fmt.type, null);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('half-float target not renderable');
  gl.viewport(0, 0, width, height);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  return { tex, fb, width, height, texel: [1 / width, 1 / height] };
}

function createDouble(gl, fmt, width, height) {
  let read = createTarget(gl, fmt, width, height);
  let write = createTarget(gl, fmt, width, height);
  return {
    get read() { return read; },
    get write() { return write; },
    texel: read.texel,
    swap() { [read, write] = [write, read]; },
    targets: () => [read, write],
  };
}

function dropTarget(gl, target) {
  gl.deleteTexture(target.tex);
  gl.deleteFramebuffer(target.fb);
}

/**
 * @param {HTMLElement} host  the colophon's ink layer; the canvas is appended to it
 * @returns {Promise<{ canvas: HTMLCanvasElement, resize: () => void, aspect: () => number,
 *   drop: (x: number, y: number, o: { area: number, tau: number, pigment: number[], seed: number }) => void,
 *   stroke: (x: number, y: number, vx: number, vy: number, feed: number, pigment: number[]) => void,
 *   step: (dt: number, decayDye: number, decayWater: number) => void, render: () => void, clear: () => void,
 *   destroy: () => void }>}
 */
export async function createInkSim(host) {
  const doc = host.ownerDocument;
  const win = doc.defaultView;
  const canvas = doc.createElement('canvas');
  canvas.className = 'colophon__ink-canvas';
  const gl2 = canvas.getContext('webgl2', CONTEXT);
  const gl = gl2 || canvas.getContext('webgl', CONTEXT);
  if (!gl) throw new Error('no WebGL');
  const lose = () => gl.getExtension('WEBGL_lose_context')?.loseContext();
  const fmt = halfFloat(gl, Boolean(gl2));
  if (!fmt) {
    lose();
    throw new Error('no renderable half-float textures');
  }

  let programs;
  try {
    programs = await buildPrograms(gl, win);
  } catch (error) {
    lose();
    throw error;
  }

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.disable(gl.BLEND);

  let fields = null;
  let cssWidth = 1;
  let cssHeight = 1;
  const blooms = [];

  const location = (pass, name) => {
    if (!pass.at.has(name)) pass.at.set(name, gl.getUniformLocation(pass.program, name));
    return pass.at.get(name);
  };

  /** Runs one pass into `dest` (a target, or null for the canvas). Values: number, [x,y], [x,y,z] or a target. */
  const blit = (name, dest, uniforms) => {
    const pass = programs[name];
    gl.useProgram(pass.program);
    let unit = 0;
    Object.entries(uniforms).forEach(([key, value]) => {
      const at = location(pass, key);
      if (value && value.tex) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, value.tex);
        gl.uniform1i(at, unit);
        unit += 1;
      } else if (typeof value === 'number') gl.uniform1f(at, value);
      else if (value.length === 2) gl.uniform2f(at, value[0], value[1]);
      else gl.uniform3f(at, value[0], value[1], value[2]);
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, dest ? dest.fb : null);
    gl.viewport(0, 0, dest ? dest.width : canvas.width, dest ? dest.height : canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const freeFields = () => {
    if (!fields) return;
    [fields.dye, fields.velocity, fields.pressure].forEach((d) => d.targets().forEach((t) => dropTarget(gl, t)));
    [fields.curl, fields.divergence].forEach((t) => dropTarget(gl, t));
    fields = null;
  };

  const aspect = () => cssWidth / cssHeight;

  const resize = () => {
    cssWidth = Math.max(1, host.clientWidth);
    cssHeight = Math.max(1, host.clientHeight);
    const ratio = Math.min(win.devicePixelRatio || 1, MAX_DPR, Math.sqrt(PIXEL_BUDGET / (cssWidth * cssHeight)));
    canvas.width = Math.max(1, Math.round(cssWidth * ratio));
    canvas.height = Math.max(1, Math.round(cssHeight * ratio));
    freeFields();
    const dye = gridSize(cssWidth, cssHeight, INK.dyeScale, INK.dyeMaxSide);
    const sim = gridSize(cssWidth, cssHeight, INK.simScale, INK.simMaxSide);
    fields = {
      dye: createDouble(gl, fmt, dye.width, dye.height),
      velocity: createDouble(gl, fmt, sim.width, sim.height),
      pressure: createDouble(gl, fmt, sim.width, sim.height),
      curl: createTarget(gl, fmt, sim.width, sim.height),
      divergence: createTarget(gl, fmt, sim.width, sim.height),
    };
    blooms.length = 0;
  };

  const splat = (field, x, y, value, sigma2) => {
    blit('SPLAT', field.write, { uTarget: field.read, uPoint: [x, y], uValue: value, uAspect: aspect(), uRadius: sigma2 });
    field.swap();
  };

  const solve = (dt, decayDye, decayWater) => {
    const { velocity, pressure, dye, curl, divergence } = fields;
    const texel = velocity.texel;
    blit('CURL', curl, { uVelocity: velocity.read, uTexel: texel });
    blit('VORTICITY', velocity.write, { uVelocity: velocity.read, uCurl: curl, uTexel: texel, uStrength: VORTICITY, uDt: dt });
    velocity.swap();
    blit('DIVERGENCE', divergence, { uVelocity: velocity.read, uTexel: texel });
    blit('SCALE', pressure.write, { uTarget: pressure.read, uValue: PRESSURE_WARM });
    pressure.swap();
    for (let i = 0; i < INK.pressureIterations; i += 1) {
      blit('PRESSURE', pressure.write, { uPressure: pressure.read, uDivergence: divergence, uTexel: texel });
      pressure.swap();
    }
    blit('GRADIENT', velocity.write, { uPressure: pressure.read, uVelocity: velocity.read, uTexel: texel });
    velocity.swap();
    blit('ADVECT', velocity.write, { uVelocity: velocity.read, uSource: velocity.read, uDt: dt, uAspect: aspect(), uDecay: decayWater });
    velocity.swap();
    blit('ADVECT', dye.write, { uVelocity: velocity.read, uSource: dye.read, uDt: dt, uAspect: aspect(), uDecay: decayDye });
    dye.swap();
  };

  const openBlooms = (dt) => {
    const { dye } = fields;
    for (let i = blooms.length - 1; i >= 0; i -= 1) {
      const b = blooms[i];
      const radius = bloomStepRadius(b.t, b.t + dt, b.area, b.tau);
      b.t += dt;
      if (radius > 0) {
        blit('BLOOM', dye.write, { uTarget: dye.read, uPoint: [b.x, b.y], uValue: b.pigment, uAspect: aspect(), uRadius: radius, uEdge: 1.5 * dye.texel[1] });
        dye.swap();
      }
      if (b.t > b.tau * BLOOM_LIFE) blooms.splice(i, 1);
    }
  };

  resize();
  host.append(canvas);

  return {
    canvas,
    resize,
    aspect,
    drop(x, y, { area, tau, pigment, seed }) {
      if (!fields) return;
      blooms.push({ x, y, t: 0, area, tau, pigment: [pigment[0], pigment[1], 0] });
      // a tall, narrow page shrinks the drop (dropAreaFor); its eddies follow the same scale
      const k = Math.sqrt(Math.min(1, aspect()));
      dropEddies(seed).forEach(({ dx, dy, fx, fy }) =>
        splat(fields.velocity, x + (dx * k) / aspect(), y + dy * k, [fx * k, fy * k, 0], EDDY_SIGMA2 * k * k),
      );
    },
    stroke(x, y, vx, vy, feed, pigment) {
      if (!fields) return;
      const speed = Math.hypot(vx, vy);
      const k = speed > MAX_STROKE_SPEED ? MAX_STROKE_SPEED / speed : 1;
      splat(fields.velocity, x, y, [vx * k * STROKE_PUSH, vy * k * STROKE_PUSH, 0], STROKE_SIGMA2 * 2);
      if (feed > 0) splat(fields.dye, x, y, [pigment[0] * feed * STROKE_INK, pigment[1] * feed * STROKE_INK, 0], STROKE_SIGMA2);
    },
    step(dt, decayDye, decayWater) {
      if (!fields || gl.isContextLost()) return;
      openBlooms(dt);
      solve(dt, decayDye, decayWater);
    },
    render() {
      if (!fields || gl.isContextLost()) return;
      blit('DISPLAY', null, {
        uDye: fields.dye.read,
        uDyeTexel: fields.dye.texel,
        uRes: [canvas.width, canvas.height],
        uSumi: SUMI,
        uWash: WASH,
        uMaxCover: MAX_COVER,
      });
    },
    clear() {
      if (!fields) return;
      blooms.length = 0;
      [fields.dye, fields.velocity, fields.pressure].forEach((d) =>
        d.targets().forEach((t) => {
          gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
        }),
      );
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    },
    destroy() {
      blooms.length = 0;
      lose();
      canvas.remove();
    },
  };
}
