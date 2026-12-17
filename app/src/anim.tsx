// Moving backgrounds for the animated themes.
//
// One canvas behind the whole window. It moves only while RAM is the window
// in front: every frame makes Windows redraw the whole window (about 14% of
// one CPU core at 15 frames a second without the graphics card, against
// 0.5% for a still theme), so nothing is drawn while you are in Roblox or
// anywhere else, while RAM is minimized, or while a launch batch is running.
// 30 frames a second with the graphics card, 15 without; one still frame
// when Windows is set to show fewer animations.

import { useEffect, useRef } from "react";

export type AnimKind = "stars" | "snow" | "fireflies" | "rain" | "code" | "bubbles" | "petals" | "embers";

/** The themes that move, by their settings name. */
export const ANIMATED_THEMES: Record<string, AnimKind> = {
  Starfield: "stars", Snowfall: "snow", Fireflies: "fireflies", Rain: "rain", CodeRain: "code", Bubbles: "bubbles", Petals: "petals", Embers: "embers",
};

const FPS_GPU = 30;
const FPS_SOFTWARE = 15;
const TAU = Math.PI * 2;

interface Scene {
  resize(w: number, h: number): void;
  step(dt: number, w: number, h: number): void;
  draw(ctx: CanvasRenderingContext2D, w: number, h: number): void;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** Twinkling stars drifting slowly left, and now and then a shooting star. */
function stars(): Scene {
  let list: Array<{ x: number; y: number; r: number; a: number; tw: number; ph: number; v: number }> = [];
  let shoot: null | { x: number; y: number; vx: number; vy: number; life: number; max: number } = null;
  let nextShoot = rand(3, 8);
  let t = 0;
  return {
    resize(w, h) {
      const n = Math.min(320, Math.round((w * h) / 6500));
      list = Array.from({ length: n }, () => ({
        x: rand(0, w), y: rand(0, h), r: Math.random() < 0.08 ? rand(1.1, 1.7) : rand(0.35, 0.95),
        a: rand(0.5, 1), tw: rand(0.5, 1.8), ph: rand(0, TAU), v: rand(1.5, 6),
      }));
    },
    step(dt, w, h) {
      t += dt;
      for (const s of list) {
        s.x -= s.v * dt;
        if (s.x < -2) { s.x = w + 2; s.y = rand(0, h); }
      }
      nextShoot -= dt;
      if (!shoot && nextShoot <= 0) {
        const ang = rand(0.25, 0.55), sp = rand(520, 820);
        shoot = { x: rand(w * 0.3, w * 1.05), y: rand(-20, h * 0.35), vx: -Math.cos(ang) * sp, vy: Math.sin(ang) * sp, life: 0, max: rand(0.6, 1.0) };
        nextShoot = rand(6, 14);
      }
      if (shoot) {
        shoot.life += dt; shoot.x += shoot.vx * dt; shoot.y += shoot.vy * dt;
        if (shoot.life > shoot.max) shoot = null;
      }
    },
    draw(ctx, w, h) {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = "#ffffff";
      for (const s of list) {
        ctx.globalAlpha = s.a * (0.6 + 0.4 * Math.sin(t * s.tw + s.ph));
        if (s.r < 1) ctx.fillRect(s.x - s.r, s.y - s.r, s.r * 2, s.r * 2);
        else { ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, TAU); ctx.fill(); }
      }
      if (shoot) {
        const k = 1 - shoot.life / shoot.max;
        const tx = shoot.x - shoot.vx * 0.14, ty = shoot.y - shoot.vy * 0.14;
        const g = ctx.createLinearGradient(shoot.x, shoot.y, tx, ty);
        g.addColorStop(0, `rgba(255,255,255,${0.95 * k})`);
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.globalAlpha = 1; ctx.strokeStyle = g; ctx.lineWidth = 1.6; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(shoot.x, shoot.y); ctx.lineTo(tx, ty); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    },
  };
}

/** Snow falling at different depths, swaying a little. */
function snow(): Scene {
  let list: Array<{ x: number; y: number; r: number; vy: number; sw: number; ph: number; a: number }> = [];
  let t = 0;
  const flake = (w: number, y: number) => {
    const depth = Math.random();
    return { x: rand(0, w), y, r: 0.7 + depth * 2.1, vy: 14 + depth * 38, sw: rand(6, 18), ph: rand(0, TAU), a: 0.25 + depth * 0.45 };
  };
  return {
    resize(w, h) { list = Array.from({ length: Math.min(160, Math.round((w * h) / 11000)) }, () => flake(w, rand(-10, h))); },
    step(dt, w, h) {
      t += dt;
      for (let i = 0; i < list.length; i++) {
        const f = list[i]!;
        f.y += f.vy * dt;
        if (f.y > h + 4) list[i] = flake(w, -4);
      }
    },
    draw(ctx, w, h) {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = "#ffffff";
      for (const f of list) {
        ctx.globalAlpha = f.a;
        ctx.beginPath(); ctx.arc(f.x + Math.sin(t * 0.8 + f.ph) * f.sw, f.y, f.r, 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
  };
}

/** Warm glowing dots wandering about and pulsing. */
function fireflies(): Scene {
  let list: Array<{ x: number; y: number; vx: number; vy: number; ph: number; sp: number; s: number }> = [];
  let t = 0;
  // The glow is drawn once and stamped, which is cheap without a graphics card.
  const sprite = document.createElement("canvas");
  sprite.width = sprite.height = 48;
  const sc = sprite.getContext("2d");
  if (sc) {
    const g = sc.createRadialGradient(24, 24, 0, 24, 24, 24);
    g.addColorStop(0, "rgba(255,246,190,1)");
    g.addColorStop(0.18, "rgba(246,222,110,.85)");
    g.addColorStop(0.5, "rgba(220,190,60,.22)");
    g.addColorStop(1, "rgba(220,190,60,0)");
    sc.fillStyle = g; sc.fillRect(0, 0, 48, 48);
  }
  return {
    resize(w, h) {
      list = Array.from({ length: Math.min(48, 12 + Math.round((w * h) / 32000)) }, () => ({
        x: rand(0, w), y: rand(h * 0.15, h), vx: rand(-12, 12), vy: rand(-12, 12), ph: rand(0, TAU), sp: rand(0.5, 1.4), s: rand(0.55, 1.1),
      }));
    },
    step(dt, w, h) {
      t += dt;
      for (const f of list) {
        f.vx += rand(-1, 1) * 40 * dt; f.vy += rand(-1, 1) * 40 * dt;
        const v = Math.hypot(f.vx, f.vy), max = 22;
        if (v > max) { f.vx *= max / v; f.vy *= max / v; }
        f.x += f.vx * dt; f.y += f.vy * dt;
        if (f.x < -24) f.x = w + 24; else if (f.x > w + 24) f.x = -24;
        if (f.y < -24) f.y = h + 24; else if (f.y > h + 24) f.y = -24;
      }
    },
    draw(ctx, w, h) {
      ctx.clearRect(0, 0, w, h);
      for (const f of list) {
        const p = Math.max(0, Math.sin(t * f.sp + f.ph));
        ctx.globalAlpha = 0.15 + 0.85 * p * p;
        const d = 48 * f.s;
        ctx.drawImage(sprite, f.x - d / 2, f.y - d / 2, d, d);
      }
      ctx.globalAlpha = 1;
    },
  };
}

/** Thin slanted streaks of rain, nearer drops longer and brighter. */
function rain(): Scene {
  let list: Array<{ x: number; y: number; l: number; v: number; a: number }> = [];
  const SLANT = 0.18;
  const drop = (w: number, y: number) => {
    const d = Math.random();
    return { x: rand(-40, w + 20), y, l: 8 + d * 16, v: 420 + d * 520, a: 0.12 + d * 0.3 };
  };
  return {
    resize(w, h) { list = Array.from({ length: Math.min(200, Math.round((w * h) / 6500)) }, () => drop(w, rand(-20, h))); },
    step(dt, w, h) {
      for (let i = 0; i < list.length; i++) {
        const r = list[i]!;
        r.y += r.v * dt; r.x += r.v * SLANT * dt;
        if (r.y > h + 20) list[i] = drop(w, -20);
      }
    },
    draw(ctx, w, h) {
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = "#b9cde6"; ctx.lineWidth = 1; ctx.lineCap = "round";
      for (const r of list) {
        ctx.globalAlpha = r.a;
        ctx.beginPath(); ctx.moveTo(r.x, r.y); ctx.lineTo(r.x - r.l * SLANT, r.y - r.l); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    },
  };
}

/** Columns of green characters falling down the screen, terminal style. */
function code(): Scene {
  const SIZE = 16;
  const GLYPHS = "01ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜ<>*+=";
  const pick = () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)]!;
  let cols: Array<{ y: number; v: number; len: number; chars: string[]; next: number }> = [];
  const column = (h: number, top: boolean) => {
    const len = Math.floor(rand(8, 22));
    return { y: top ? rand(-h, 0) : rand(0, h), v: rand(60, 150), len, chars: Array.from({ length: len }, pick), next: rand(0.05, 0.25) };
  };
  return {
    resize(w, h) { cols = Array.from({ length: Math.ceil(w / SIZE) }, () => column(h, false)); },
    step(dt, _w, h) {
      for (let i = 0; i < cols.length; i++) {
        const c = cols[i]!;
        c.y += c.v * dt;
        c.next -= dt;
        if (c.next <= 0) { c.chars.pop(); c.chars.unshift(pick()); c.next = rand(0.05, 0.25); }
        if (c.y - c.len * SIZE > h) cols[i] = column(h, true);
      }
    },
    draw(ctx, w, h) {
      ctx.clearRect(0, 0, w, h);
      ctx.font = `${SIZE - 2}px "Cascadia Mono", Consolas, monospace`;
      ctx.textBaseline = "top";
      for (let i = 0; i < cols.length; i++) {
        const c = cols[i]!, x = i * SIZE;
        for (let k = 0; k < c.len; k++) {
          const y = c.y - k * SIZE;
          if (y < -SIZE || y > h) continue;
          if (k === 0) { ctx.globalAlpha = 0.9; ctx.fillStyle = "#d8ffd8"; }
          else { ctx.globalAlpha = 0.55 * (1 - k / c.len); ctx.fillStyle = "#39d353"; }
          ctx.fillText(c.chars[k]!, x, y);
        }
      }
      ctx.globalAlpha = 1;
    },
  };
}

/** Soft bubbles rising and wobbling, with a small highlight. */
function bubbles(): Scene {
  let list: Array<{ x: number; y: number; r: number; v: number; ph: number; sw: number }> = [];
  let t = 0;
  const bubble = (w: number, y: number) => ({ x: rand(0, w), y, r: rand(3, 16), v: rand(14, 42), ph: rand(0, TAU), sw: rand(4, 14) });
  return {
    resize(w, h) { list = Array.from({ length: Math.min(70, Math.round((w * h) / 18000)) }, () => bubble(w, rand(0, h + 20))); },
    step(dt, w, h) {
      t += dt;
      for (let i = 0; i < list.length; i++) {
        const b = list[i]!;
        b.y -= b.v * dt;
        if (b.y < -b.r - 4) list[i] = bubble(w, h + 20);
      }
    },
    draw(ctx, w, h) {
      ctx.clearRect(0, 0, w, h);
      ctx.lineWidth = 1;
      for (const b of list) {
        const x = b.x + Math.sin(t * 0.9 + b.ph) * b.sw;
        ctx.globalAlpha = 0.35; ctx.strokeStyle = "#9eeaff";
        ctx.beginPath(); ctx.arc(x, b.y, b.r, 0, TAU); ctx.stroke();
        ctx.globalAlpha = 0.08; ctx.fillStyle = "#9eeaff"; ctx.fill();
        ctx.globalAlpha = 0.5; ctx.fillStyle = "#ffffff";
        ctx.beginPath(); ctx.arc(x - b.r * 0.35, b.y - b.r * 0.35, Math.max(0.8, b.r * 0.18), 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
  };
}

/** Pink petals drifting down and turning over. */
function petals(): Scene {
  let list: Array<{ x: number; y: number; s: number; vy: number; vx: number; rot: number; vr: number; ph: number; c: string }> = [];
  let t = 0;
  const COLORS = ["#ffb7cf", "#ffc9da", "#f7a1bf", "#ffd9e4"];
  const petal = (w: number, y: number) => ({
    x: rand(-40, w), y, s: rand(4, 8), vy: rand(22, 48), vx: rand(8, 26), rot: rand(0, TAU), vr: rand(-1.6, 1.6), ph: rand(0, TAU),
    c: COLORS[Math.floor(Math.random() * COLORS.length)]!,
  });
  return {
    resize(w, h) { list = Array.from({ length: Math.min(60, Math.round((w * h) / 20000)) }, () => petal(w, rand(-20, h))); },
    step(dt, w, h) {
      t += dt;
      for (let i = 0; i < list.length; i++) {
        const p = list[i]!;
        p.y += p.vy * dt; p.x += (p.vx + Math.sin(t + p.ph) * 14) * dt; p.rot += p.vr * dt;
        if (p.y > h + 12 || p.x > w + 40) list[i] = petal(w, -12);
      }
    },
    draw(ctx, w, h) {
      ctx.clearRect(0, 0, w, h);
      for (const p of list) {
        ctx.save();
        ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        // Turning over: squash one way as it spins.
        ctx.scale(1, 0.35 + 0.65 * Math.abs(Math.sin(t * 1.3 + p.ph)));
        ctx.globalAlpha = 0.75; ctx.fillStyle = p.c;
        ctx.beginPath(); ctx.ellipse(0, 0, p.s, p.s * 0.6, 0, 0, TAU); ctx.fill();
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    },
  };
}

/** Sparks rising from the bottom, flickering and fading as they cool. */
function embers(): Scene {
  let list: Array<{ x: number; y: number; vy: number; vx: number; life: number; max: number; r: number; ph: number }> = [];
  const ember = (w: number, h: number, fresh: boolean) => {
    const max = rand(4, 9);
    return { x: rand(0, w), y: h + rand(0, 30), vy: rand(30, 75), vx: rand(-8, 8), life: fresh ? rand(0, max) : 0, max, r: rand(0.8, 2.2), ph: rand(0, TAU) };
  };
  return {
    resize(w, h) {
      list = Array.from({ length: Math.min(90, Math.round((w * h) / 12000)) }, () => {
        const e = ember(w, h, true);
        e.y = h - e.vy * e.life;
        return e;
      });
    },
    step(dt, w, h) {
      for (let i = 0; i < list.length; i++) {
        const e = list[i]!;
        e.life += dt; e.y -= e.vy * dt; e.x += (e.vx + Math.sin(e.life * 2 + e.ph) * 10) * dt;
        if (e.life > e.max || e.y < -10) list[i] = ember(w, h, false);
      }
    },
    draw(ctx, w, h) {
      ctx.clearRect(0, 0, w, h);
      for (const e of list) {
        const k = 1 - e.life / e.max;
        ctx.globalAlpha = Math.max(0, k) * (0.7 + 0.3 * Math.sin(e.life * 12 + e.ph));
        ctx.fillStyle = k > 0.6 ? "#ffd37a" : k > 0.3 ? "#ff9a3c" : "#e0502a";
        ctx.beginPath(); ctx.arc(e.x, e.y, e.r, 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
  };
}

const SCENES: Record<AnimKind, () => Scene> = { stars, snow, fireflies, rain, code, bubbles, petals, embers };

export function AnimatedBackground({ kind, busy, gpu }: { kind: AnimKind | null; busy: boolean; gpu: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const fpsRef = useRef(FPS_SOFTWARE);
  fpsRef.current = gpu ? FPS_GPU : FPS_SOFTWARE;
  const kick = useRef<() => void>(() => {});
  useEffect(() => kick.current(), [busy]);
  useEffect(() => {
    const cv = ref.current;
    if (!cv || !kind) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const scene = SCENES[kind]();
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0, h = 0;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth; h = window.innerHeight;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      scene.resize(w, h);
      scene.step(0, w, h);
      scene.draw(ctx, w, h);
    };
    resize();
    window.addEventListener("resize", resize);
    let raf = 0;
    let last = 0;
    const live = () => !still && !document.hidden && document.hasFocus() && !busyRef.current;
    const loop = (now: number) => {
      // Stop asking for frames at all when not wanted; `start` picks it up.
      if (!live()) { raf = 0; return; }
      raf = requestAnimationFrame(loop);
      if (now - last < 1000 / fpsRef.current - 2) return;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      scene.step(dt, w, h);
      scene.draw(ctx, w, h);
    };
    const start = () => {
      if (raf || !live()) return;
      last = performance.now();
      raf = requestAnimationFrame(loop);
    };
    kick.current = start;
    window.addEventListener("focus", start);
    document.addEventListener("visibilitychange", start);
    start();
    return () => {
      cancelAnimationFrame(raf);
      kick.current = () => {};
      window.removeEventListener("resize", resize);
      window.removeEventListener("focus", start);
      document.removeEventListener("visibilitychange", start);
    };
  }, [kind]);
  if (!kind) return null;
  return <canvas ref={ref} className="anim-bg" aria-hidden />;
}
