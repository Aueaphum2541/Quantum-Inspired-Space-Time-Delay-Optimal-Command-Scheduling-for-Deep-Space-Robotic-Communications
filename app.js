(() => {
  "use strict";

  const DAY = 86400;
  const HOUR = 3600;
  const MINUTE = 60;
  const C = 3e8;
  const AU = 149_597_870_700;
  const DEG = Math.PI / 180;

  const P = {
    c: C,
    tauP: 2,
    deltaMin: 30,
    D0: 2.25e11,
    A1: 7.5e10,
    A2: 1.2e10,
    phi1: 0.4,
    phi2: 1.3,
    pSyn: 780 * DAY,
    alpha: 0.92,
    sigmaXi: 0.85,
    conjunctionWidth: 0.11,
    blackoutPeriodDays: 210,
    blackoutDurationDays: 12,
    horizonDays: 25
  };

  const ACTIONS = {
    move: { label: "Move forward", duration: 45 * MINUTE, color: [0.25, 0.95, 1.0], distanceKm: 32 },
    left: { label: "Turn left", duration: 18 * MINUTE, color: [1.0, 0.74, 0.36], turn: -34 },
    right: { label: "Turn right", duration: 18 * MINUTE, color: [1.0, 0.74, 0.36], turn: 34 },
    drill: { label: "Drill sample", duration: 3 * HOUR, color: [0.86, 0.42, 0.25], science: true },
    photo: { label: "Panorama photo", duration: 36 * MINUTE, color: [0.6, 0.88, 1.0], science: true },
    telemetry: { label: "Send telemetry", duration: 22 * MINUTE, color: [0.55, 1.0, 0.68], science: true }
  };

  const dom = {
    canvas: document.getElementById("sceneCanvas"),
    missionDate: document.getElementById("missionDate"),
    missionTime: document.getElementById("missionTime"),
    delayMetric: document.getElementById("delayMetric"),
    distanceMetric: document.getElementById("distanceMetric"),
    visibilityMetric: document.getElementById("visibilityMetric"),
    timeScrub: document.getElementById("timeScrub"),
    playBtn: document.getElementById("playBtn"),
    stepBackBtn: document.getElementById("stepBackBtn"),
    stepForwardBtn: document.getElementById("stepForwardBtn"),
    speedSelect: document.getElementById("speedSelect"),
    resetViewBtn: document.getElementById("resetViewBtn"),
    targetArrival: document.getElementById("targetArrival"),
    actionSelect: document.getElementById("actionSelect"),
    priorityInput: document.getElementById("priorityInput"),
    priorityOutput: document.getElementById("priorityOutput"),
    schedulerSelect: document.getElementById("schedulerSelect"),
    plannerBadge: document.getElementById("plannerBadge"),
    planCommandBtn: document.getElementById("planCommandBtn"),
    sendNowBtn: document.getElementById("sendNowBtn"),
    batchBtn: document.getElementById("batchBtn"),
    roverMode: document.getElementById("roverMode"),
    roverLat: document.getElementById("roverLat"),
    roverLon: document.getElementById("roverLon"),
    roverHeading: document.getElementById("roverHeading"),
    roverDistance: document.getElementById("roverDistance"),
    commandQueue: document.getElementById("commandQueue"),
    clearCompletedBtn: document.getElementById("clearCompletedBtn"),
    eventLog: document.getElementById("eventLog"),
    eventCount: document.getElementById("eventCount"),
    activeSignalTitle: document.getElementById("activeSignalTitle"),
    activeSignalEta: document.getElementById("activeSignalEta"),
    signalProgress: document.getElementById("signalProgress"),
    timelineTicks: document.getElementById("timelineTicks"),
    toast: document.getElementById("toast")
  };

  const missionStart = new Date("2026-05-04T00:00:00+07:00");

  const state = {
    t: 0,
    playing: false,
    speed: Number(dom.speedSelect.value),
    focus: "wide",
    camera: {
      yaw: -0.72,
      pitch: 0.45,
      distance: 45,
      target: [0, 0, 0],
      desiredTarget: [0, 0, 0],
      desiredDistance: 45
    },
    pointer: {
      dragging: false,
      x: 0,
      y: 0
    },
    commands: [],
    events: [],
    nextCommandId: 1,
    roverBase: {
      lat: 18.38,
      lon: 77.58,
      heading: 42,
      distanceKm: 0
    },
    lastUiHash: "",
    toastTimer: 0
  };

  const V3 = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0]
    ],
    length: (a) => Math.hypot(a[0], a[1], a[2]),
    normalize(a) {
      const l = Math.hypot(a[0], a[1], a[2]) || 1;
      return [a[0] / l, a[1] / l, a[2] / l];
    },
    lerp: (a, b, t) => [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t
    ]
  };

  const M4 = {
    identity() {
      return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    },
    multiply(a, b) {
      const o = new Array(16);
      for (let r = 0; r < 4; r += 1) {
        for (let c = 0; c < 4; c += 1) {
          o[c * 4 + r] =
            a[0 * 4 + r] * b[c * 4 + 0] +
            a[1 * 4 + r] * b[c * 4 + 1] +
            a[2 * 4 + r] * b[c * 4 + 2] +
            a[3 * 4 + r] * b[c * 4 + 3];
        }
      }
      return o;
    },
    perspective(fovy, aspect, near, far) {
      const f = 1 / Math.tan(fovy / 2);
      const nf = 1 / (near - far);
      return [
        f / aspect, 0, 0, 0,
        0, f, 0, 0,
        0, 0, (far + near) * nf, -1,
        0, 0, (2 * far * near) * nf, 0
      ];
    },
    lookAt(eye, center, up) {
      const z = V3.normalize(V3.sub(eye, center));
      const x = V3.normalize(V3.cross(up, z));
      const y = V3.cross(z, x);
      return [
        x[0], y[0], z[0], 0,
        x[1], y[1], z[1], 0,
        x[2], y[2], z[2], 0,
        -V3.dot(x, eye), -V3.dot(y, eye), -V3.dot(z, eye), 1
      ];
    },
    translate(v) {
      return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, v[0], v[1], v[2], 1];
    },
    scale(v) {
      return [v[0], 0, 0, 0, 0, v[1], 0, 0, 0, 0, v[2], 0, 0, 0, 0, 1];
    },
    rotateY(a) {
      const c = Math.cos(a);
      const s = Math.sin(a);
      return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
    },
    rotateX(a) {
      const c = Math.cos(a);
      const s = Math.sin(a);
      return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1];
    },
    rotateZ(a) {
      const c = Math.cos(a);
      const s = Math.sin(a);
      return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    },
    compose(position, rotationY, scale) {
      return M4.multiply(M4.translate(position), M4.multiply(M4.rotateY(rotationY), M4.scale(scale)));
    },
    fromBasis(position, right, up, forward, scale) {
      return [
        right[0] * scale[0], right[1] * scale[0], right[2] * scale[0], 0,
        up[0] * scale[1], up[1] * scale[1], up[2] * scale[1], 0,
        forward[0] * scale[2], forward[1] * scale[2], forward[2] * scale[2], 0,
        position[0], position[1], position[2], 1
      ];
    }
  };

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function smoothstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function fract(x) {
    return x - Math.floor(x);
  }

  function seededNoise(x) {
    return fract(Math.sin(x * 12.9898 + 78.233) * 43758.5453123);
  }

  function earthMarsDistance(t, p = P) {
    const phase = 2 * Math.PI * (t / p.pSyn);
    const d = p.D0 + p.A1 * Math.cos(phase + p.phi1) + p.A2 * Math.cos(2 * phase + p.phi2);
    return Math.max(d, 6e10);
  }

  function oneWayLightTime(t, p = P) {
    return earthMarsDistance(t, p) / p.c;
  }

  function conjunctionPhase(t, p = P) {
    return fract(t / p.pSyn);
  }

  function visibilityMask(t, p = P) {
    const phase = conjunctionPhase(t, p);
    const conjBlackout = Math.abs(phase - 0.5) < p.conjunctionWidth;
    const blackoutPeriod = p.blackoutPeriodDays * DAY;
    const blackoutDuration = p.blackoutDurationDays * DAY;
    const periodicBlackout = ((t % blackoutPeriod) + blackoutPeriod) % blackoutPeriod < blackoutDuration;
    return !(conjBlackout || periodicBlackout);
  }

  function visibilityMargin(t, p = P) {
    const phase = conjunctionPhase(t, p);
    const conjMargin = Math.abs(phase - 0.5) - p.conjunctionWidth;
    const blackoutPeriod = p.blackoutPeriodDays * DAY;
    const blackoutDuration = p.blackoutDurationDays * DAY;
    const cycle = ((t % blackoutPeriod) + blackoutPeriod) % blackoutPeriod;
    const cycleMargin = cycle / blackoutPeriod - blackoutDuration / blackoutPeriod;
    return Math.min(conjMargin, cycleMargin);
  }

  function sigmaStationary(p = P) {
    return p.sigmaXi / Math.sqrt(Math.max(1e-12, 1 - p.alpha ** 2));
  }

  function deterministicJitter(t, commandId) {
    const base = seededNoise(t * 0.000017 + commandId * 9.17) - 0.5;
    const wave = Math.sin(t * 0.000091 + commandId * 1.73) * 0.6;
    return (base + wave) * sigmaStationary(P) * 1.6;
  }

  function scheduleCost(releaseTime, targetTime, priority, methodBias = 0) {
    const arrival = releaseTime + oneWayLightTime(releaseTime) + P.tauP + methodBias;
    const err = arrival - targetTime;
    const margin = visibilityMargin(releaseTime);
    const visPenalty = visibilityMask(releaseTime) ? 0 : (Math.abs(margin) + 1) ** 2 * 2e8;
    const boundaryPenalty = releaseTime < 0 || releaseTime > P.horizonDays * DAY ? 5e7 : 0;
    return priority * err * err + visPenalty + boundaryPenalty;
  }

  function feasibilityProjectSingle(t) {
    let r = clamp(t, 0, 780 * DAY);
    for (let i = 0; i < 360; i += 1) {
      if (visibilityMask(r)) return r;
      r += 60;
    }
    return r;
  }

  function qisaOptimizeSingle(targetTime, priority) {
    let best = feasibilityProjectSingle(targetTime - oneWayLightTime(targetTime) - P.tauP);
    let bestCost = scheduleCost(best, targetTime, priority);
    let temp = 5e7;
    let step = 280;
    let current = best;
    let currentCost = bestCost;
    const seed = Math.round(targetTime / 19 + priority * 113);

    for (let i = 0; i < 420; i += 1) {
      const tunnel = seededNoise(seed + i * 3.1) < 0.16;
      const direction = seededNoise(seed + i * 8.3) - 0.5;
      const jump = direction * step * (tunnel ? 14 : 1);
      const candidate = feasibilityProjectSingle(current + jump);
      const candidateCost = scheduleCost(candidate, targetTime, priority);
      const accept =
        candidateCost <= currentCost ||
        seededNoise(seed + i * 11.7) < Math.exp((currentCost - candidateCost) / Math.max(temp, 1e-9));
      if (accept) {
        current = candidate;
        currentCost = candidateCost;
      }
      if (candidateCost < bestCost) {
        best = candidate;
        bestCost = candidateCost;
      }
      temp *= 0.992;
      step *= 0.996;
    }
    return best;
  }

  function scheduleRelease(targetTime, method, priority) {
    const nominal = targetTime - oneWayLightTime(targetTime) - P.tauP;
    if (method === "nominal") return nominal;
    if (method === "robust") return feasibilityProjectSingle(nominal - 1.5 * sigmaStationary(P));
    if (method === "sequential") return feasibilityProjectSingle(nominal);
    return qisaOptimizeSingle(targetTime, priority);
  }

  function secondsToDate(t) {
    return new Date(missionStart.getTime() + t * 1000);
  }

  function dateToSeconds(date) {
    return (date.getTime() - missionStart.getTime()) / 1000;
  }

  function toDateInputValue(date) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function formatDate(t) {
    return secondsToDate(t).toLocaleDateString("th-TH", {
      year: "numeric",
      month: "short",
      day: "numeric",
      timeZone: "Asia/Bangkok"
    });
  }

  function formatClock(t) {
    return secondsToDate(t).toLocaleTimeString("th-TH", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      timeZone: "Asia/Bangkok",
      hour12: false
    });
  }

  function formatDuration(seconds) {
    const sign = seconds < 0 ? "-" : "";
    const s = Math.abs(seconds);
    if (s < 90) return `${sign}${s.toFixed(0)}s`;
    if (s < HOUR * 3) return `${sign}${(s / MINUTE).toFixed(1)}m`;
    if (s < DAY * 3) return `${sign}${(s / HOUR).toFixed(1)}h`;
    return `${sign}${(s / DAY).toFixed(1)}d`;
  }

  function formatDistance(meters) {
    if (meters > AU * 0.1) return `${(meters / AU).toFixed(2)} AU`;
    return `${(meters / 1e9).toFixed(1)}M km`;
  }

  function formatDegrees(v) {
    return `${v.toFixed(2)}°`;
  }

  function pushEvent(text, t = state.t) {
    state.events.unshift({
      t,
      text
    });
    state.events = state.events.slice(0, 80);
    updateEventLog();
  }

  function toast(text) {
    dom.toast.textContent = text;
    dom.toast.classList.add("show");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => dom.toast.classList.remove("show"), 2600);
  }

  class GLProgram {
    constructor(gl, vertexSource, fragmentSource) {
      this.gl = gl;
      this.program = createProgram(gl, vertexSource, fragmentSource);
      this.attribs = new Map();
      this.uniforms = new Map();
    }
    use() {
      this.gl.useProgram(this.program);
    }
    attrib(name) {
      if (!this.attribs.has(name)) {
        this.attribs.set(name, this.gl.getAttribLocation(this.program, name));
      }
      return this.attribs.get(name);
    }
    uniform(name) {
      if (!this.uniforms.has(name)) {
        this.uniforms.set(name, this.gl.getUniformLocation(this.program, name));
      }
      return this.uniforms.get(name);
    }
  }

  function createShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const info = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(info || "Shader compile failed");
    }
    return shader;
  }

  function createProgram(gl, vs, fs) {
    const program = gl.createProgram();
    gl.attachShader(program, createShader(gl, gl.VERTEX_SHADER, vs));
    gl.attachShader(program, createShader(gl, gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const info = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(info || "Program link failed");
    }
    return program;
  }

  function makeBuffer(gl, data, target = gl.ARRAY_BUFFER) {
    const buffer = gl.createBuffer();
    gl.bindBuffer(target, buffer);
    gl.bufferData(target, data, gl.STATIC_DRAW);
    return buffer;
  }

  function makeSphere(rows = 72, cols = 96) {
    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];

    for (let r = 0; r <= rows; r += 1) {
      const v = r / rows;
      const theta = v * Math.PI;
      const sinTheta = Math.sin(theta);
      const cosTheta = Math.cos(theta);
      for (let c = 0; c <= cols; c += 1) {
        const u = c / cols;
        const phi = u * Math.PI * 2;
        const x = Math.cos(phi) * sinTheta;
        const y = cosTheta;
        const z = Math.sin(phi) * sinTheta;
        positions.push(x, y, z);
        normals.push(x, y, z);
        uvs.push(u, v);
      }
    }

    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const a = r * (cols + 1) + c;
        const b = a + cols + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }

    return { positions, normals, uvs, indices };
  }

  function makeCube() {
    const p = [
      -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1,
      1, -1, -1, -1, -1, -1, -1, 1, -1, 1, 1, -1,
      -1, 1, 1, 1, 1, 1, 1, 1, -1, -1, 1, -1,
      -1, -1, -1, 1, -1, -1, 1, -1, 1, -1, -1, 1,
      1, -1, 1, 1, -1, -1, 1, 1, -1, 1, 1, 1,
      -1, -1, -1, -1, -1, 1, -1, 1, 1, -1, 1, -1
    ];
    const n = [
      0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1,
      0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1,
      0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0,
      0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0,
      1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0,
      -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0
    ];
    const uv = new Array(24).fill(0).flatMap((_, i) => [i % 2, Math.floor(i / 2) % 2]);
    const idx = [];
    for (let f = 0; f < 6; f += 1) {
      const o = f * 4;
      idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    return { positions: p, normals: n, uvs: uv, indices: idx };
  }

  function makeLineCircle(radius, segments = 256) {
    const pts = [];
    for (let i = 0; i <= segments; i += 1) {
      const a = (i / segments) * Math.PI * 2;
      pts.push(Math.cos(a) * radius, 0, Math.sin(a) * radius);
    }
    return pts;
  }

  function makeStars(count = 1800) {
    const pts = [];
    const colors = [];
    for (let i = 0; i < count; i += 1) {
      const z = seededNoise(i * 1.7) * 2 - 1;
      const a = seededNoise(i * 3.9) * Math.PI * 2;
      const r = Math.sqrt(Math.max(0, 1 - z * z));
      const dist = 95 + seededNoise(i * 8.1) * 55;
      pts.push(Math.cos(a) * r * dist, z * dist, Math.sin(a) * r * dist);
      const hot = seededNoise(i * 5.2);
      colors.push(0.65 + hot * 0.35, 0.72 + hot * 0.25, 0.82 + hot * 0.18);
    }
    return { pts, colors, count };
  }

  class Mesh {
    constructor(gl, geometry) {
      this.gl = gl;
      this.count = geometry.indices.length;
      this.position = makeBuffer(gl, new Float32Array(geometry.positions));
      this.normal = makeBuffer(gl, new Float32Array(geometry.normals));
      this.uv = makeBuffer(gl, new Float32Array(geometry.uvs));
      this.index = makeBuffer(gl, new Uint16Array(geometry.indices), gl.ELEMENT_ARRAY_BUFFER);
    }
    bind(program) {
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.position);
      const pos = program.attrib("aPosition");
      gl.enableVertexAttribArray(pos);
      gl.vertexAttribPointer(pos, 3, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.normal);
      const normal = program.attrib("aNormal");
      if (normal >= 0) {
        gl.enableVertexAttribArray(normal);
        gl.vertexAttribPointer(normal, 3, gl.FLOAT, false, 0, 0);
      }

      gl.bindBuffer(gl.ARRAY_BUFFER, this.uv);
      const uv = program.attrib("aUv");
      if (uv >= 0) {
        gl.enableVertexAttribArray(uv);
        gl.vertexAttribPointer(uv, 2, gl.FLOAT, false, 0, 0);
      }

      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.index);
    }
    draw() {
      this.gl.drawElements(this.gl.TRIANGLES, this.count, this.gl.UNSIGNED_SHORT, 0);
    }
  }

  const planetVS = `
    attribute vec3 aPosition;
    attribute vec3 aNormal;
    attribute vec2 aUv;
    uniform mat4 uModel;
    uniform mat4 uView;
    uniform mat4 uProj;
    varying vec3 vNormal;
    varying vec3 vWorld;
    varying vec2 vUv;
    void main() {
      vec4 world = uModel * vec4(aPosition, 1.0);
      vWorld = world.xyz;
      vNormal = normalize((uModel * vec4(aNormal, 0.0)).xyz);
      vUv = aUv;
      gl_Position = uProj * uView * world;
    }
  `;

  const planetFS = `
    precision mediump float;
    varying vec3 vNormal;
    varying vec3 vWorld;
    varying vec2 vUv;
    uniform vec3 uLightDir;
    uniform vec3 uCamera;
    uniform float uTime;
    uniform int uPlanet;
    uniform float uAlpha;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }
    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      float a = hash(i);
      float b = hash(i + vec2(1.0, 0.0));
      float c = hash(i + vec2(0.0, 1.0));
      float d = hash(i + vec2(1.0, 1.0));
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;
    }
    float fbm(vec2 p) {
      float v = 0.0;
      float a = 0.5;
      for (int i = 0; i < 5; i++) {
        v += a * noise(p);
        p *= 2.02;
        a *= 0.52;
      }
      return v;
    }
    vec3 earthColor(vec2 uv, vec3 n) {
      float lat = abs(uv.y - 0.5) * 2.0;
      float continents = fbm(vec2(uv.x * 9.0, uv.y * 4.5) + vec2(0.07, 0.0));
      continents += 0.24 * sin((uv.x * 16.0 + fbm(uv * 4.0) * 3.0));
      float landMask = smoothstep(0.52, 0.62, continents - lat * 0.08);
      vec3 ocean = mix(vec3(0.02, 0.12, 0.28), vec3(0.02, 0.35, 0.52), fbm(uv * 26.0));
      vec3 land = mix(vec3(0.12, 0.36, 0.17), vec3(0.53, 0.43, 0.22), fbm(uv * 18.0));
      vec3 ice = vec3(0.82, 0.92, 0.94);
      vec3 col = mix(ocean, land, landMask);
      col = mix(col, ice, smoothstep(0.72, 0.9, lat));
      float cloud = smoothstep(0.58, 0.75, fbm(uv * vec2(18.0, 8.0) + vec2(uTime * 0.01, 0.0)));
      cloud *= 1.0 - smoothstep(0.78, 0.98, lat);
      col = mix(col, vec3(0.92, 0.98, 1.0), cloud * 0.38);
      return col;
    }
    vec3 marsColor(vec2 uv, vec3 n) {
      float dunes = fbm(uv * vec2(18.0, 7.0) + vec2(0.4, 1.7));
      float rock = fbm(uv * 45.0);
      float lat = abs(uv.y - 0.5) * 2.0;
      vec3 rust = mix(vec3(0.50, 0.20, 0.11), vec3(0.88, 0.46, 0.23), dunes);
      vec3 dark = vec3(0.24, 0.12, 0.10);
      float crater = smoothstep(0.82, 0.96, rock) * smoothstep(0.34, 0.8, dunes);
      vec3 col = mix(rust, dark, crater * 0.5);
      col += 0.09 * sin(uv.y * 70.0 + fbm(uv * 8.0) * 4.0);
      col = mix(col, vec3(0.85, 0.76, 0.63), smoothstep(0.84, 0.97, lat) * 0.7);
      return col;
    }
    void main() {
      vec3 n = normalize(vNormal);
      vec3 view = normalize(uCamera - vWorld);
      float lambert = max(dot(n, normalize(uLightDir)), 0.0);
      float rim = pow(1.0 - max(dot(n, view), 0.0), 2.2);
      vec3 col;
      float alpha = uAlpha;
      if (uPlanet == 0) {
        col = earthColor(vUv, n);
        col *= 0.18 + lambert * 1.05;
        col += vec3(0.08, 0.28, 0.42) * rim;
      } else if (uPlanet == 1) {
        col = marsColor(vUv, n);
        col *= 0.2 + lambert * 1.0;
        col += vec3(0.45, 0.16, 0.06) * rim * 0.8;
      } else if (uPlanet == 2) {
        float pulse = 0.08 * sin(uTime * 2.0 + vUv.x * 30.0);
        col = vec3(1.0, 0.62, 0.22) + vec3(1.0, 0.24, 0.04) * fbm(vUv * 16.0 + uTime * 0.03);
        col += pulse;
      } else {
        col = vec3(0.28, 0.84, 1.0) * (0.16 + rim * 1.5);
        alpha = rim * 0.52;
      }
      gl_FragColor = vec4(col, alpha);
    }
  `;

  const objectVS = `
    attribute vec3 aPosition;
    attribute vec3 aNormal;
    uniform mat4 uModel;
    uniform mat4 uView;
    uniform mat4 uProj;
    varying vec3 vNormal;
    varying vec3 vWorld;
    void main() {
      vec4 world = uModel * vec4(aPosition, 1.0);
      vWorld = world.xyz;
      vNormal = normalize((uModel * vec4(aNormal, 0.0)).xyz);
      gl_Position = uProj * uView * world;
    }
  `;

  const objectFS = `
    precision mediump float;
    varying vec3 vNormal;
    varying vec3 vWorld;
    uniform vec3 uColor;
    uniform vec3 uLightDir;
    uniform vec3 uCamera;
    uniform float uAlpha;
    void main() {
      vec3 n = normalize(vNormal);
      vec3 view = normalize(uCamera - vWorld);
      float light = max(dot(n, normalize(uLightDir)), 0.0);
      float rim = pow(1.0 - max(dot(n, view), 0.0), 2.0);
      vec3 color = uColor * (0.26 + light * 0.86) + rim * vec3(0.2, 0.65, 0.9);
      gl_FragColor = vec4(color, uAlpha);
    }
  `;

  const lineVS = `
    attribute vec3 aPosition;
    uniform mat4 uView;
    uniform mat4 uProj;
    void main() {
      gl_Position = uProj * uView * vec4(aPosition, 1.0);
    }
  `;

  const lineFS = `
    precision mediump float;
    uniform vec3 uColor;
    uniform float uAlpha;
    void main() {
      gl_FragColor = vec4(uColor, uAlpha);
    }
  `;

  const starVS = `
    attribute vec3 aPosition;
    attribute vec3 aColor;
    uniform mat4 uView;
    uniform mat4 uProj;
    varying vec3 vColor;
    void main() {
      vColor = aColor;
      vec4 clip = uProj * uView * vec4(aPosition, 1.0);
      gl_Position = clip;
      gl_PointSize = 1.2 + 70.0 / max(clip.w, 1.0);
    }
  `;

  const starFS = `
    precision mediump float;
    varying vec3 vColor;
    void main() {
      vec2 p = gl_PointCoord * 2.0 - 1.0;
      float d = dot(p, p);
      if (d > 1.0) discard;
      gl_FragColor = vec4(vColor, smoothstep(1.0, 0.0, d));
    }
  `;

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = canvas.getContext("webgl", {
        antialias: true,
        alpha: false,
        powerPreference: "high-performance"
      });
      if (!gl) {
        throw new Error("WebGL is not available in this browser.");
      }
      this.gl = gl;
      this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      this.planetProgram = new GLProgram(gl, planetVS, planetFS);
      this.objectProgram = new GLProgram(gl, objectVS, objectFS);
      this.lineProgram = new GLProgram(gl, lineVS, lineFS);
      this.starProgram = new GLProgram(gl, starVS, starFS);
      this.sphere = new Mesh(gl, makeSphere());
      this.smallSphere = new Mesh(gl, makeSphere(24, 32));
      this.cube = new Mesh(gl, makeCube());
      this.orbitEarth = makeBuffer(gl, new Float32Array(makeLineCircle(18)));
      this.orbitMars = makeBuffer(gl, new Float32Array(makeLineCircle(30)));
      this.signalBuffer = gl.createBuffer();
      this.pathBuffer = gl.createBuffer();
      const stars = makeStars();
      this.starCount = stars.count;
      this.starPositions = makeBuffer(gl, new Float32Array(stars.pts));
      this.starColors = makeBuffer(gl, new Float32Array(stars.colors));
      this.resize();
      window.addEventListener("resize", () => this.resize());
    }

    resize() {
      const w = Math.floor(this.canvas.clientWidth * this.pixelRatio);
      const h = Math.floor(this.canvas.clientHeight * this.pixelRatio);
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
    }

    cameraMatrices() {
      const { yaw, pitch, distance, target } = state.camera;
      const cp = Math.cos(pitch);
      const eye = [
        target[0] + Math.sin(yaw) * cp * distance,
        target[1] + Math.sin(pitch) * distance,
        target[2] + Math.cos(yaw) * cp * distance
      ];
      const aspect = this.canvas.width / Math.max(1, this.canvas.height);
      return {
        eye,
        view: M4.lookAt(eye, target, [0, 1, 0]),
        proj: M4.perspective(48 * DEG, aspect, 0.05, 240)
      };
    }

    drawStars(view, proj) {
      const gl = this.gl;
      const p = this.starProgram;
      p.use();
      gl.depthMask(false);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.starPositions);
      const pos = p.attrib("aPosition");
      gl.enableVertexAttribArray(pos);
      gl.vertexAttribPointer(pos, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.starColors);
      const col = p.attrib("aColor");
      gl.enableVertexAttribArray(col);
      gl.vertexAttribPointer(col, 3, gl.FLOAT, false, 0, 0);
      gl.uniformMatrix4fv(p.uniform("uView"), false, new Float32Array(view));
      gl.uniformMatrix4fv(p.uniform("uProj"), false, new Float32Array(proj));
      gl.drawArrays(gl.POINTS, 0, this.starCount);
      gl.depthMask(true);
    }

    drawOrbit(buffer, count, view, proj, color, alpha) {
      const gl = this.gl;
      const p = this.lineProgram;
      p.use();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      const pos = p.attrib("aPosition");
      gl.enableVertexAttribArray(pos);
      gl.vertexAttribPointer(pos, 3, gl.FLOAT, false, 0, 0);
      gl.uniformMatrix4fv(p.uniform("uView"), false, new Float32Array(view));
      gl.uniformMatrix4fv(p.uniform("uProj"), false, new Float32Array(proj));
      gl.uniform3fv(p.uniform("uColor"), new Float32Array(color));
      gl.uniform1f(p.uniform("uAlpha"), alpha);
      gl.drawArrays(gl.LINE_STRIP, 0, count);
    }

    drawPlanet(mesh, model, planet, view, proj, eye, alpha = 1) {
      const gl = this.gl;
      const p = this.planetProgram;
      p.use();
      mesh.bind(p);
      gl.uniformMatrix4fv(p.uniform("uModel"), false, new Float32Array(model));
      gl.uniformMatrix4fv(p.uniform("uView"), false, new Float32Array(view));
      gl.uniformMatrix4fv(p.uniform("uProj"), false, new Float32Array(proj));
      gl.uniform3fv(p.uniform("uLightDir"), new Float32Array(V3.normalize([-0.6, 0.28, 0.74])));
      gl.uniform3fv(p.uniform("uCamera"), new Float32Array(eye));
      gl.uniform1f(p.uniform("uTime"), performance.now() * 0.001);
      gl.uniform1i(p.uniform("uPlanet"), planet);
      gl.uniform1f(p.uniform("uAlpha"), alpha);
      mesh.draw();
    }

    drawObject(mesh, model, color, view, proj, eye, alpha = 1) {
      const gl = this.gl;
      const p = this.objectProgram;
      p.use();
      mesh.bind(p);
      gl.uniformMatrix4fv(p.uniform("uModel"), false, new Float32Array(model));
      gl.uniformMatrix4fv(p.uniform("uView"), false, new Float32Array(view));
      gl.uniformMatrix4fv(p.uniform("uProj"), false, new Float32Array(proj));
      gl.uniform3fv(p.uniform("uLightDir"), new Float32Array(V3.normalize([-0.6, 0.28, 0.74])));
      gl.uniform3fv(p.uniform("uCamera"), new Float32Array(eye));
      gl.uniform3fv(p.uniform("uColor"), new Float32Array(color));
      gl.uniform1f(p.uniform("uAlpha"), alpha);
      mesh.draw();
    }

    drawLine(points, view, proj, color, alpha, mode = this.gl.LINE_STRIP) {
      const gl = this.gl;
      const p = this.lineProgram;
      p.use();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.signalBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.DYNAMIC_DRAW);
      const pos = p.attrib("aPosition");
      gl.enableVertexAttribArray(pos);
      gl.vertexAttribPointer(pos, 3, gl.FLOAT, false, 0, 0);
      gl.uniformMatrix4fv(p.uniform("uView"), false, new Float32Array(view));
      gl.uniformMatrix4fv(p.uniform("uProj"), false, new Float32Array(proj));
      gl.uniform3fv(p.uniform("uColor"), new Float32Array(color));
      gl.uniform1f(p.uniform("uAlpha"), alpha);
      gl.drawArrays(mode, 0, points.length / 3);
    }

    render() {
      this.resize();
      const gl = this.gl;
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clearColor(0.005, 0.009, 0.018, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

      updateCameraTarget();
      const bodies = getBodies(state.t);
      const { eye, view, proj } = this.cameraMatrices();
      this.drawStars(view, proj);

      this.drawOrbit(this.orbitEarth, 257, view, proj, [0.3, 0.78, 0.95], 0.22);
      this.drawOrbit(this.orbitMars, 257, view, proj, [0.93, 0.42, 0.2], 0.2);

      const sunModel = M4.compose([0, 0, 0], 0, [3.8, 3.8, 3.8]);
      this.drawPlanet(this.sphere, sunModel, 2, view, proj, eye, 1);

      const earthModel = M4.multiply(
        M4.translate(bodies.earth),
        M4.multiply(M4.rotateY(state.t / DAY * Math.PI * 2), M4.scale([2.0, 2.0, 2.0]))
      );
      this.drawPlanet(this.sphere, earthModel, 0, view, proj, eye, 1);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      this.drawPlanet(this.sphere, M4.multiply(M4.translate(bodies.earth), M4.scale([2.12, 2.12, 2.12])), 3, view, proj, eye, 0.45);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

      const marsRotation = state.t / (24.6229 * HOUR) * Math.PI * 2;
      const marsModel = M4.multiply(
        M4.translate(bodies.mars),
        M4.multiply(M4.rotateY(marsRotation), M4.scale([1.14, 1.14, 1.14]))
      );
      this.drawPlanet(this.sphere, marsModel, 1, view, proj, eye, 1);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      this.drawPlanet(this.sphere, M4.multiply(M4.translate(bodies.mars), M4.scale([1.22, 1.22, 1.22])), 3, view, proj, eye, 0.26);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

      this.drawSignalNetwork(bodies, view, proj, eye);
      this.drawRover(bodies, view, proj, eye, marsRotation);
    }

    drawSignalNetwork(bodies, view, proj, eye) {
      const active = getActiveSignals(state.t);
      const visibleFuture = state.commands
        .filter((cmd) => state.t < cmd.arrivalTime && cmd.arrivalTime - state.t < 8 * HOUR)
        .slice(0, 5);

      for (const cmd of visibleFuture) {
        const path = signalPathFor(cmd, bodies, 64);
        this.drawLine(flattenPoints(path), view, proj, ACTIONS[cmd.action].color, cmd.releaseTime <= state.t ? 0.34 : 0.12);
      }

      for (const cmd of active) {
        const progress = clamp((state.t - cmd.releaseTime) / Math.max(1, cmd.arrivalTime - cmd.releaseTime), 0, 1);
        const path = signalPathFor(cmd, bodies, 90);
        const count = Math.max(2, Math.floor(path.length * progress));
        this.drawLine(flattenPoints(path.slice(0, count)), view, proj, ACTIONS[cmd.action].color, 0.9);
        const packet = bezierAt(path, progress);
        const model = M4.compose(packet, performance.now() * 0.004, [0.18, 0.18, 0.18]);
        this.drawObject(this.smallSphere, model, ACTIONS[cmd.action].color, view, proj, eye, 0.92);
      }
    }

    drawRover(bodies, view, proj, eye, marsRotation) {
      const pose = computeRoverPoseAt(state.t);
      const basis = roverBasis(bodies.mars, 1.14, pose.lat, pose.lon, pose.heading, marsRotation);
      const upLift = V3.scale(basis.up, 0.1);
      const center = V3.add(basis.position, upLift);

      const chassis = M4.fromBasis(center, basis.right, basis.up, basis.forward, [0.16, 0.055, 0.24]);
      this.drawObject(this.cube, chassis, [0.83, 0.82, 0.74], view, proj, eye, 1);

      const deck = M4.fromBasis(V3.add(center, V3.scale(basis.up, 0.085)), basis.right, basis.up, basis.forward, [0.11, 0.035, 0.16]);
      this.drawObject(this.cube, deck, [0.18, 0.36, 0.42], view, proj, eye, 1);

      const mastPos = V3.add(center, V3.scale(basis.up, 0.22));
      const mast = M4.fromBasis(mastPos, basis.right, basis.up, basis.forward, [0.025, 0.15, 0.025]);
      this.drawObject(this.cube, mast, [0.88, 0.74, 0.48], view, proj, eye, 1);

      const head = M4.fromBasis(V3.add(mastPos, V3.scale(basis.forward, 0.045)), basis.right, basis.up, basis.forward, [0.07, 0.045, 0.055]);
      this.drawObject(this.cube, head, [0.12, 0.22, 0.24], view, proj, eye, 1);

      const wheelOffsets = [
        [-0.18, -0.035, 0.15],
        [0.18, -0.035, 0.15],
        [-0.18, -0.035, -0.15],
        [0.18, -0.035, -0.15],
        [-0.18, -0.035, 0.0],
        [0.18, -0.035, 0.0]
      ];
      for (const o of wheelOffsets) {
        const pos = V3.add(center, V3.add(V3.scale(basis.right, o[0]), V3.add(V3.scale(basis.up, o[1]), V3.scale(basis.forward, o[2]))));
        const wheel = M4.fromBasis(pos, basis.right, basis.up, basis.forward, [0.065, 0.065, 0.035]);
        this.drawObject(this.smallSphere, wheel, [0.05, 0.06, 0.07], view, proj, eye, 1);
      }

      const trail = computeRoverTrail(state.t, bodies.mars, marsRotation);
      if (trail.length > 1) {
        this.drawLine(flattenPoints(trail), view, proj, [0.95, 0.64, 0.34], 0.64);
      }
    }
  }

  function getBodies(t) {
    const earthAngle = (t / (365.25 * DAY)) * Math.PI * 2 + 0.18;
    const marsAngle = (t / (686.98 * DAY)) * Math.PI * 2 + 1.12;
    const earth = [Math.cos(earthAngle) * 18, 0, Math.sin(earthAngle) * 18];
    const mars = [Math.cos(marsAngle) * 30, Math.sin(marsAngle * 0.13) * 0.7, Math.sin(marsAngle) * 30];
    return { earth, mars };
  }

  function updateCameraTarget() {
    const bodies = getBodies(state.t);
    const pose = computeRoverPoseAt(state.t);
    const basis = roverBasis(bodies.mars, 1.14, pose.lat, pose.lon, pose.heading, state.t / (24.6229 * HOUR) * Math.PI * 2);
    if (state.focus === "earth") {
      state.camera.desiredTarget = bodies.earth;
      state.camera.desiredDistance = 9;
    } else if (state.focus === "mars") {
      state.camera.desiredTarget = bodies.mars;
      state.camera.desiredDistance = 8;
    } else if (state.focus === "rover") {
      state.camera.desiredTarget = basis.position;
      state.camera.desiredDistance = 4.2;
    } else {
      state.camera.desiredTarget = [0, 0, 0];
      state.camera.desiredDistance = 45;
    }
    state.camera.target = V3.lerp(state.camera.target, state.camera.desiredTarget, 0.075);
    state.camera.distance += (state.camera.desiredDistance - state.camera.distance) * 0.075;
  }

  function surfaceVector(lat, lon, rotation = 0) {
    const la = lat * DEG;
    const lo = lon * DEG + rotation;
    const c = Math.cos(la);
    return [Math.cos(lo) * c, Math.sin(la), Math.sin(lo) * c];
  }

  function roverBasis(center, radius, lat, lon, heading, rotation) {
    const up = V3.normalize(surfaceVector(lat, lon, rotation));
    const globalY = [0, 1, 0];
    let east = V3.normalize(V3.cross(globalY, up));
    if (V3.length(east) < 0.01) east = [1, 0, 0];
    const north = V3.normalize(V3.cross(up, east));
    const h = heading * DEG;
    const forward = V3.normalize(V3.add(V3.scale(north, Math.cos(h)), V3.scale(east, Math.sin(h))));
    const right = V3.normalize(V3.cross(forward, up));
    const position = V3.add(center, V3.scale(up, radius));
    return { up, east, north, forward, right, position };
  }

  function movePose(pose, distanceKm) {
    const marsRadiusKm = 3389.5;
    const angular = distanceKm / marsRadiusKm / DEG;
    const h = pose.heading * DEG;
    const latRad = pose.lat * DEG;
    const dLat = Math.cos(h) * angular;
    const dLon = (Math.sin(h) * angular) / Math.max(0.2, Math.cos(latRad));
    return {
      lat: clamp(pose.lat + dLat, -80, 80),
      lon: wrapLon(pose.lon + dLon),
      heading: pose.heading,
      distanceKm: pose.distanceKm + Math.abs(distanceKm)
    };
  }

  function wrapLon(lon) {
    let v = lon;
    while (v > 180) v -= 360;
    while (v < -180) v += 360;
    return v;
  }

  function applyActionToPose(pose, cmd) {
    const action = ACTIONS[cmd.action];
    if (cmd.action === "move") return movePose(pose, action.distanceKm);
    if (cmd.action === "left" || cmd.action === "right") {
      return { ...pose, heading: (pose.heading + action.turn + 360) % 360 };
    }
    return pose;
  }

  function interpolatePose(a, b, t) {
    return {
      lat: a.lat + (b.lat - a.lat) * t,
      lon: a.lon + (b.lon - a.lon) * t,
      heading: a.heading + shortestAngleDelta(a.heading, b.heading) * t,
      distanceKm: a.distanceKm + (b.distanceKm - a.distanceKm) * t
    };
  }

  function shortestAngleDelta(a, b) {
    let d = ((b - a + 540) % 360) - 180;
    if (d === -180) d = 180;
    return d;
  }

  function computeRoverPoseAt(t) {
    let pose = { ...state.roverBase };
    const sorted = [...state.commands].sort((a, b) => a.arrivalTime - b.arrivalTime);
    for (const cmd of sorted) {
      if (cmd.arrivalTime > t) break;
      const next = applyActionToPose(pose, cmd);
      const action = ACTIONS[cmd.action];
      if (t < cmd.arrivalTime + action.duration) {
        return interpolatePose(pose, next, smoothstep(0, 1, (t - cmd.arrivalTime) / action.duration));
      }
      pose = next;
    }
    return pose;
  }

  function computeRoverTrail(t, marsCenter, marsRotation) {
    const pts = [];
    let pose = { ...state.roverBase };
    pts.push(V3.add(marsCenter, V3.scale(surfaceVector(pose.lat, pose.lon, marsRotation), 1.165)));
    const sorted = [...state.commands]
      .filter((cmd) => cmd.arrivalTime <= t && cmd.action === "move")
      .sort((a, b) => a.arrivalTime - b.arrivalTime);
    for (const cmd of sorted) {
      pose = applyActionToPose(pose, cmd);
      pts.push(V3.add(marsCenter, V3.scale(surfaceVector(pose.lat, pose.lon, marsRotation), 1.165)));
    }
    return pts.slice(-24);
  }

  function signalPathFor(cmd, bodies, segments) {
    const earthSurface = V3.add(bodies.earth, V3.scale(V3.normalize(V3.sub(bodies.earth, [0, 0, 0])), 2.25));
    const marsSurface = V3.add(bodies.mars, V3.scale(V3.normalize(V3.sub(bodies.mars, [0, 0, 0])), 1.35));
    const mid = V3.scale(V3.add(earthSurface, marsSurface), 0.5);
    const lift = V3.normalize(V3.add(mid, [0, 8, 0]));
    const control = V3.add(mid, V3.scale(lift, 8.5));
    const pts = [];
    for (let i = 0; i <= segments; i += 1) {
      const t = i / segments;
      const a = V3.lerp(earthSurface, control, t);
      const b = V3.lerp(control, marsSurface, t);
      pts.push(V3.lerp(a, b, t));
    }
    return pts;
  }

  function bezierAt(points, t) {
    const idx = clamp(Math.floor(t * (points.length - 1)), 0, points.length - 1);
    return points[idx];
  }

  function flattenPoints(points) {
    const out = [];
    for (const p of points) out.push(p[0], p[1], p[2]);
    return out;
  }

  function getStatus(cmd, t) {
    if (t < cmd.releaseTime) return "scheduled";
    if (t < cmd.arrivalTime) return visibilityMask(cmd.releaseTime) ? "in transit" : "blackout risk";
    if (t < cmd.arrivalTime + ACTIONS[cmd.action].duration) return "executing";
    return "complete";
  }

  function getActiveSignals(t) {
    return state.commands.filter((cmd) => cmd.releaseTime <= t && t <= cmd.arrivalTime);
  }

  function createCommand({ action, targetTime, method, priority, transmitNow = false }) {
    const id = state.nextCommandId;
    const releaseTime = transmitNow ? state.t : scheduleRelease(targetTime, method, priority);
    const lightTime = oneWayLightTime(releaseTime);
    const jitter = deterministicJitter(releaseTime, id);
    const arrivalTime = releaseTime + lightTime + P.tauP + jitter;
    const command = {
      id,
      action,
      targetTime,
      releaseTime,
      arrivalTime,
      lightTime,
      jitter,
      priority,
      method: transmitNow ? "manual" : method,
      createdAt: state.t
    };
    state.nextCommandId += 1;
    state.commands.push(command);
    state.commands.sort((a, b) => a.releaseTime - b.releaseTime);
    const label = ACTIONS[action].label;
    const msg = transmitNow
      ? `Transmitted ${label}; Mars arrival ${formatDate(arrivalTime)} ${formatClock(arrivalTime)}.`
      : `Planned ${label}; release ${formatDate(releaseTime)} ${formatClock(releaseTime)}.`;
    pushEvent(msg);
    toast(msg);
    updateQueue();
    return command;
  }

  function createBatch() {
    const plan = [
      ["photo", 2.5 * HOUR, 8],
      ["move", 4.2 * HOUR, 9],
      ["left", 5.4 * HOUR, 6],
      ["move", 7.1 * HOUR, 9],
      ["drill", 10.0 * HOUR, 10],
      ["telemetry", 14.0 * HOUR, 7]
    ];
    for (const [action, offset, priority] of plan) {
      createCommand({
        action,
        targetTime: state.t + offset + oneWayLightTime(state.t),
        method: "qisa",
        priority,
        transmitNow: false
      });
    }
    pushEvent("Generated QISA-lite sol batch with visibility projection.");
  }

  function updateUi(force = false) {
    const delay = oneWayLightTime(state.t);
    const distance = earthMarsDistance(state.t);
    const visible = visibilityMask(state.t);
    const pose = computeRoverPoseAt(state.t);
    const active = getActiveSignals(state.t)[0];
    const hash = [
      Math.floor(state.t),
      state.commands.length,
      active ? active.id : "none",
      visible ? 1 : 0,
      Math.round(pose.lat * 100),
      Math.round(pose.lon * 100)
    ].join(":");
    if (!force && hash === state.lastUiHash) return;
    state.lastUiHash = hash;

    dom.missionDate.textContent = formatDate(state.t);
    dom.missionTime.textContent = formatClock(state.t);
    dom.delayMetric.textContent = formatDuration(delay);
    dom.distanceMetric.textContent = formatDistance(distance);
    dom.visibilityMetric.textContent = visible ? "Clear uplink" : "Blackout window";
    dom.visibilityMetric.style.color = visible ? "var(--green)" : "var(--red)";
    dom.roverLat.textContent = formatDegrees(pose.lat);
    dom.roverLon.textContent = formatDegrees(pose.lon);
    dom.roverHeading.textContent = formatDegrees((pose.heading + 360) % 360);
    dom.roverDistance.textContent = `${pose.distanceKm.toFixed(1)} km`;

    const roverStatus = state.commands.some((cmd) => getStatus(cmd, state.t) === "executing") ? "executing" : "standby";
    dom.roverMode.textContent = roverStatus;
    dom.roverMode.style.borderColor = roverStatus === "executing" ? "rgba(255, 189, 92, 0.5)" : "rgba(62, 232, 255, 0.24)";

    if (active) {
      const progress = clamp((state.t - active.releaseTime) / (active.arrivalTime - active.releaseTime), 0, 1);
      dom.activeSignalTitle.textContent = `${ACTIONS[active.action].label} #${active.id}`;
      dom.activeSignalEta.textContent = `ETA ${formatDuration(active.arrivalTime - state.t)}`;
      dom.signalProgress.style.width = `${progress * 100}%`;
    } else {
      const next = state.commands.find((cmd) => state.t < cmd.releaseTime);
      dom.activeSignalTitle.textContent = next ? `Next: ${ACTIONS[next.action].label} #${next.id}` : "No active uplink";
      dom.activeSignalEta.textContent = next ? `Release in ${formatDuration(next.releaseTime - state.t)}` : "-";
      dom.signalProgress.style.width = "0%";
    }
    updateQueue();
    updateTicks();
  }

  function updateQueue() {
    if (!state.commands.length) {
      dom.commandQueue.innerHTML = `<div class="queue-row"><div class="queue-body">No commands yet. Plan an arrival time or transmit immediately.</div></div>`;
      return;
    }
    dom.commandQueue.innerHTML = state.commands
      .slice()
      .sort((a, b) => a.releaseTime - b.releaseTime)
      .map((cmd) => {
        const action = ACTIONS[cmd.action];
        const status = getStatus(cmd, state.t);
        const color = status === "complete" ? "var(--green)" : status === "in transit" ? "var(--cyan)" : status === "executing" ? "var(--amber)" : "var(--muted)";
        const arrival = `${formatDate(cmd.arrivalTime)} ${formatClock(cmd.arrivalTime)}`;
        const release = `${formatDate(cmd.releaseTime)} ${formatClock(cmd.releaseTime)}`;
        return `
          <article class="queue-row">
            <span class="queue-indicator" style="color:${color}; background:${color}"></span>
            <div class="queue-body">
              <div class="queue-title">
                <strong>${action.label} #${cmd.id}</strong>
                <span class="queue-state">${status}</span>
              </div>
              <div class="queue-meta">
                <span>release ${release}</span>
                <span>arrival ${arrival}</span>
                <span>delay ${formatDuration(cmd.lightTime)}</span>
                <span>${cmd.method}</span>
              </div>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function updateEventLog() {
    dom.eventCount.textContent = `${state.events.length} events`;
    dom.eventLog.innerHTML = state.events
      .slice(0, 24)
      .map((event) => `
        <div class="event-row">
          <time>${formatClock(event.t)}</time>
          <span>${event.text}</span>
        </div>
      `)
      .join("");
  }

  function updateTicks() {
    const ticks = [];
    for (let i = 0; i < 6; i += 1) {
      const offset = (i - 1) * 2 * HOUR;
      ticks.push(`<span>${formatClock(state.t + offset)}</span>`);
    }
    dom.timelineTicks.innerHTML = ticks.join("");
  }

  function setTime(t) {
    state.t = clamp(t, 0, 780 * DAY);
    dom.timeScrub.value = (state.t / DAY).toFixed(2);
    updateUi(true);
  }

  function initInputs() {
    dom.targetArrival.value = toDateInputValue(secondsToDate(state.t + 2 * HOUR + oneWayLightTime(state.t)));
    dom.priorityOutput.value = dom.priorityInput.value;
    dom.priorityOutput.textContent = dom.priorityInput.value;

    dom.timeScrub.addEventListener("input", () => {
      state.t = Number(dom.timeScrub.value) * DAY;
      dom.targetArrival.value = toDateInputValue(secondsToDate(state.t + 2 * HOUR + oneWayLightTime(state.t)));
      updateUi(true);
    });

    dom.playBtn.addEventListener("click", () => {
      state.playing = !state.playing;
      dom.playBtn.textContent = state.playing ? "Pause" : "Play";
    });

    dom.stepBackBtn.addEventListener("click", () => setTime(state.t - HOUR));
    dom.stepForwardBtn.addEventListener("click", () => setTime(state.t + HOUR));
    dom.speedSelect.addEventListener("change", () => {
      state.speed = Number(dom.speedSelect.value);
    });

    dom.priorityInput.addEventListener("input", () => {
      dom.priorityOutput.value = dom.priorityInput.value;
      dom.priorityOutput.textContent = dom.priorityInput.value;
    });

    dom.planCommandBtn.addEventListener("click", () => {
      const target = new Date(dom.targetArrival.value);
      if (Number.isNaN(target.getTime())) {
        toast("Please choose a valid arrival date.");
        return;
      }
      createCommand({
        action: dom.actionSelect.value,
        targetTime: clamp(dateToSeconds(target), 0, 780 * DAY),
        method: dom.schedulerSelect.value,
        priority: Number(dom.priorityInput.value),
        transmitNow: false
      });
    });

    dom.sendNowBtn.addEventListener("click", () => {
      createCommand({
        action: dom.actionSelect.value,
        targetTime: state.t + oneWayLightTime(state.t),
        method: "manual",
        priority: Number(dom.priorityInput.value),
        transmitNow: true
      });
    });

    dom.batchBtn.addEventListener("click", createBatch);
    dom.clearCompletedBtn.addEventListener("click", () => {
      state.commands = state.commands.filter((cmd) => getStatus(cmd, state.t) !== "complete");
      updateQueue();
      toast("Cleared completed commands.");
    });

    dom.resetViewBtn.addEventListener("click", () => {
      state.camera.yaw = -0.72;
      state.camera.pitch = 0.45;
      state.focus = "wide";
      document.querySelectorAll(".segment").forEach((b) => b.classList.toggle("active", b.dataset.focus === "wide"));
    });

    document.querySelectorAll(".segment").forEach((button) => {
      button.addEventListener("click", () => {
        state.focus = button.dataset.focus;
        document.querySelectorAll(".segment").forEach((b) => b.classList.toggle("active", b === button));
      });
    });

    document.querySelectorAll("[data-drive]").forEach((button) => {
      button.addEventListener("click", () => {
        const action = button.dataset.drive;
        createCommand({
          action,
          targetTime: state.t + oneWayLightTime(state.t) + 20 * MINUTE,
          method: "qisa",
          priority: action === "move" ? 9 : 6,
          transmitNow: true
        });
      });
    });
  }

  function initCameraControls() {
    const canvas = dom.canvas;
    canvas.addEventListener("pointerdown", (event) => {
      state.pointer.dragging = true;
      state.pointer.x = event.clientX;
      state.pointer.y = event.clientY;
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener("pointermove", (event) => {
      if (!state.pointer.dragging) return;
      const dx = event.clientX - state.pointer.x;
      const dy = event.clientY - state.pointer.y;
      state.pointer.x = event.clientX;
      state.pointer.y = event.clientY;
      state.camera.yaw -= dx * 0.005;
      state.camera.pitch = clamp(state.camera.pitch - dy * 0.004, -1.25, 1.25);
    });
    canvas.addEventListener("pointerup", (event) => {
      state.pointer.dragging = false;
      try {
        canvas.releasePointerCapture(event.pointerId);
      } catch (_) {
        /* Pointer capture may already be released on some browsers. */
      }
    });
    canvas.addEventListener("wheel", (event) => {
      event.preventDefault();
      state.camera.desiredDistance = clamp(state.camera.desiredDistance * (1 + event.deltaY * 0.001), 3.0, 90);
      state.camera.distance = clamp(state.camera.distance * (1 + event.deltaY * 0.001), 3.0, 90);
    }, { passive: false });
  }

  function seedMission() {
    pushEvent("Mission clock initialized from 4 May 2026, Asia/Bangkok.");
    pushEvent("Physics channel loaded from notebook surrogate: synodic distance, blackout, jitter.");
    createCommand({
      action: "photo",
      targetTime: 2.1 * HOUR + oneWayLightTime(0),
      method: "qisa",
      priority: 8,
      transmitNow: false
    });
    createCommand({
      action: "move",
      targetTime: 4.0 * HOUR + oneWayLightTime(0),
      method: "qisa",
      priority: 9,
      transmitNow: false
    });
  }

  let renderer;
  let lastFrame = performance.now();

  function animate(now) {
    const dt = Math.min(0.08, (now - lastFrame) / 1000);
    lastFrame = now;
    if (state.playing) {
      setTime(state.t + dt * state.speed);
    } else {
      updateUi();
    }
    renderer.render();
    requestAnimationFrame(animate);
  }

  function boot() {
    try {
      renderer = new Renderer(dom.canvas);
      initInputs();
      initCameraControls();
      seedMission();
      setTime(0);
      requestAnimationFrame(animate);
    } catch (error) {
      console.error(error);
      document.body.insertAdjacentHTML(
        "beforeend",
        `<div class="noscript">WebGL startup failed: ${String(error.message || error)}</div>`
      );
    }
  }

  boot();
})();
