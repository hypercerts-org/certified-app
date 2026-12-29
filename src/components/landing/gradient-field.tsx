"use client";

// The slow, animated WebGL color gradient behind the landing page's dark
// sections.

import { useEffect, useRef } from "react";

/*
 * Slow, grainy WebGL colour field matching hypercerts.org v2. Four colours mix
 * through domain-warped simplex noise so the plate drifts organically rather
 * than looping. A CSS gradient sits underneath for instant first paint; the
 * canvas fades in once the first frame draws, pauses off-screen or when the tab
 * hides, draws one static frame under reduced motion, and releases its WebGL
 * context cleanly on unmount.
 */

export type GradientPreset = "certified" | "night" | "deep";

const PRESETS: Record<GradientPreset, [string, string, string, string]> = {
  // Certified's signature dusk mineral-teal field from hypercerts.org Section 05
  certified: ["#0a2230", "#155e6b", "#3a929b", "#86c2c2"],
  // Deep architectural mineral night for the Foundation trust plate
  night: ["#070b09", "#0c2228", "#144d56", "#28767d"],
  // Lush deep mineral-canopy for the closing invitation plate
  deep: ["#061c24", "#0e525d", "#24868c", "#7bc8c4"],
};

const FALLBACK: Record<GradientPreset, string> = {
  certified:
    "radial-gradient(115% 90% at 10% 100%, #0a2230 0%, transparent 62%), radial-gradient(95% 85% at 90% 8%, #86c2c2 0%, transparent 58%), radial-gradient(80% 70% at 55% 55%, #3a929b 0%, transparent 72%), #155e6b",
  night:
    "radial-gradient(90% 80% at 82% 96%, #28767d 0%, transparent 56%), radial-gradient(80% 70% at 18% 28%, #0c2228 0%, transparent 70%), #070b09",
  deep: "radial-gradient(120% 90% at 10% 100%, #061c24 0%, transparent 60%), radial-gradient(90% 80% at 92% 6%, #7bc8c4 0%, transparent 54%), radial-gradient(80% 70% at 58% 60%, #24868c 0%, transparent 70%), #0e525d",
};

const VERT = `
attribute vec2 p;
void main(){ gl_Position = vec4(p, 0.0, 1.0); }
`;

const FRAG = `
precision highp float;
uniform vec2 u_res;
uniform float u_time;
uniform float u_seed;
uniform vec3 c0; uniform vec3 c1; uniform vec3 c2; uniform vec3 c3;
uniform float u_grain;

vec3 mod289(vec3 x){return x - floor(x * (1.0/289.0)) * 289.0;}
vec2 mod289(vec2 x){return x - floor(x * (1.0/289.0)) * 289.0;}
vec3 permute(vec3 x){return mod289(((x*34.0)+1.0)*x);}
float snoise(vec2 v){
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0,0.0) : vec2(0.0,1.0);
  vec4 x12 = x0.xyxy + C.xxzz; x12.xy -= i1;
  i = mod289(i);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0,x0), dot(x12.xy,x12.xy), dot(x12.zw,x12.zw)), 0.0);
  m = m*m; m = m*m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0*a0 + h*h);
  vec3 g; g.x = a0.x * x0.x + h.x * x0.y; g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }

void main(){
  vec2 uv = gl_FragCoord.xy / u_res.xy;
  float aspect = u_res.x / max(u_res.y, 1.0);
  vec2 q = vec2(uv.x * aspect, uv.y) * 1.15;
  float t = u_time * 0.035 + u_seed;

  vec2 w = vec2(snoise(q + vec2(t, -t*0.7)), snoise(q + vec2(-t*0.6, t) + 3.1));
  vec2 r = q + 0.55 * w;
  float n1 = snoise(r * 0.9 + vec2(t*0.5, 1.7)) * 0.5 + 0.5;
  float n2 = snoise(r * 1.4 - vec2(2.3, t*0.4)) * 0.5 + 0.5;

  float h = clamp(uv.y * 0.85 + (n1 - 0.5) * 0.75, 0.0, 1.0);
  vec3 col = mix(c0, c1, smoothstep(0.0, 0.42, h));
  col = mix(col, c2, smoothstep(0.32, 0.72, h + (n2 - 0.5) * 0.3));
  col = mix(col, c3, smoothstep(0.62, 1.0, h + (n2 - 0.5) * 0.2));

  float g = hash(gl_FragCoord.xy + fract(u_time) * 100.0) - 0.5;
  col += g * u_grain;
  gl_FragColor = vec4(col, 1.0);
}
`;

function toRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export default function GradientField({
  preset = "certified",
  seed = 0,
  grain = 0.065,
  speed = 0.9,
  still = false,
}: {
  preset?: GradientPreset;
  seed?: number;
  grain?: number;
  speed?: number;
  still?: boolean;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const key = PRESETS[preset].join(",");

  useEffect(() => {
    const host = hostRef.current;
    if (!host || still) return;
    let teardown: (() => void) | null = null;
    const near = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting || teardown) return;
        near.disconnect();
        teardown = mountField(host, key.split(","), seed, grain, speed);
      },
      { rootMargin: "600px 0px" },
    );
    near.observe(host);
    return () => {
      near.disconnect();
      teardown?.();
    };
  }, [key, seed, grain, speed, still]);

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      className="lp-field"
      style={{ background: FALLBACK[preset] }}
    />
  );
}

function mountField(
  host: HTMLElement,
  cols: string[],
  seed: number,
  grain: number,
  speed: number,
): () => void {
  const canvas = document.createElement("canvas");
  canvas.className = "lp-field__canvas";
  host.appendChild(canvas);
  const gl = canvas.getContext("webgl", {
    antialias: false,
    alpha: false,
    premultipliedAlpha: false,
    powerPreference: "low-power",
  });
  if (!gl || gl.isContextLost()) {
    canvas.remove();
    return () => {};
  }

  const compile = (type: number, src: string) => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    return shader;
  };

  const prog = gl.createProgram();
  const vs = compile(gl.VERTEX_SHADER, VERT);
  const fs = compile(gl.FRAGMENT_SHADER, FRAG);
  const release = () => {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    canvas.remove();
  };
  if (!prog || !vs || !fs) {
    release();
    return () => {};
  }

  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    release();
    return () => {};
  }
  // biome-ignore lint/correctness/useHookAtTopLevel: WebGLRenderingContext.useProgram is not a React hook
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW,
  );
  const positionAttribute = gl.getAttribLocation(prog, "p");
  gl.enableVertexAttribArray(positionAttribute);
  gl.vertexAttribPointer(positionAttribute, 2, gl.FLOAT, false, 0, 0);

  const resolutionUniform = gl.getUniformLocation(prog, "u_res");
  const uTime = gl.getUniformLocation(prog, "u_time");
  const uniformNames = ["c0", "c1", "c2", "c3"] as const;
  for (let i = 0; i < uniformNames.length; i++) {
    gl.uniform3fv(gl.getUniformLocation(prog, uniformNames[i]), toRgb(cols[i]));
  }
  gl.uniform1f(gl.getUniformLocation(prog, "u_seed"), seed);
  gl.uniform1f(gl.getUniformLocation(prog, "u_grain"), grain);

  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  let raf = 0;
  let running = false;
  let visible = false;
  let lost = false;
  const start = performance.now() - seed * 1000;

  const draw = (now: number) => {
    if (lost) return;
    gl.uniform1f(uTime, ((now - start) / 1000) * speed);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    if (!canvas.dataset.ready) canvas.dataset.ready = "1";
  };
  const loop = (now: number) => {
    draw(now);
    raf = requestAnimationFrame(loop);
  };
  const play = () => {
    if (running || reduce || lost) return;
    running = true;
    raf = requestAnimationFrame(loop);
  };
  const pause = () => {
    running = false;
    cancelAnimationFrame(raf);
  };
  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const scale = 0.6;
    const w = Math.max(2, Math.round(rect.width * dpr * scale));
    const h = Math.max(2, Math.round(rect.height * dpr * scale));
    canvas.width = w;
    canvas.height = h;
    gl.viewport(0, 0, w, h);
    gl.uniform2f(resolutionUniform, w, h);
  };

  const onLost = (e: Event) => {
    e.preventDefault();
    lost = true;
    pause();
    delete canvas.dataset.ready;
  };
  canvas.addEventListener("webglcontextlost", onLost);

  resize();
  draw(performance.now());
  const ro = new ResizeObserver(() => {
    resize();
    if (!running) draw(performance.now());
  });
  ro.observe(canvas);

  const io = new IntersectionObserver(
    ([entry]) => {
      visible = Boolean(entry?.isIntersecting);
      if (visible && !document.hidden) play();
      else pause();
    },
    { rootMargin: "100px" },
  );
  io.observe(canvas);
  const onVis = () => (document.hidden ? pause() : visible && play());
  document.addEventListener("visibilitychange", onVis);

  return () => {
    pause();
    io.disconnect();
    ro.disconnect();
    document.removeEventListener("visibilitychange", onVis);
    canvas.removeEventListener("webglcontextlost", onLost);
    release();
  };
}
