import { useEffect, useRef, useState } from 'react';
import { CloudSky, NightSky, type Scene, type SceneKind } from '../lib/ambient';
import type { ScenePref } from '../lib/theme';

function isDark() {
  const t = document.documentElement.dataset.theme;
  return t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
}

function resolve(pref: ScenePref): SceneKind | null {
  if (pref === 'off') return null;
  if (pref === 'auto') return isDark() ? 'night' : 'clouds';
  return pref;
}

/**
 * The animated background. One canvas, fixed behind the app; it pauses when the window is hidden,
 * and draws a single still frame when the computer is set to reduce motion.
 */
export function Ambient() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [kind, setKind] = useState<SceneKind | null>(() => resolve(currentPref()));

  // Follow the setting and the light/dark mode (and the accent/surface, which tint the sky).
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const update = () => { setKind(resolve(currentPref())); setVersion((v) => v + 1); };
    const mo = new MutationObserver(update);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-scene', 'data-accent', 'data-surface'] });
    const mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', update);
    return () => { mo.disconnect(); mq.removeEventListener('change', update); };
  }, []);

  useEffect(() => {
    const el = canvas.current;
    if (!el || !kind) return;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    const scene: Scene = kind === 'night' ? new NightSky() : new CloudSky();
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let w = 0, h = 0, raf = 0, last = performance.now(), t = 0;

    const size = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5); // sharp enough, and keeps the GPU cool
      w = window.innerWidth; h = window.innerHeight;
      el.width = Math.round(w * dpr); el.height = Math.round(h * dpr);
      el.style.width = `${w}px`; el.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      scene.resize(w, h, dpr);
      scene.frame(ctx, t, 0, window.scrollY);
    };
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now; t += dt;
      scene.frame(ctx, t, dt, window.scrollY);
      raf = requestAnimationFrame(loop);
    };
    const start = () => { if (!still && !raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(loop); } };
    const stop = () => { cancelAnimationFrame(raf); raf = 0; };
    const vis = () => (document.hidden ? stop() : start());
    let resizeTimer = 0;
    const onResize = () => { window.clearTimeout(resizeTimer); resizeTimer = window.setTimeout(size, 120); };
    const onScroll = () => { if (still) scene.frame(ctx, t, 0, window.scrollY); };

    size();
    start();
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      stop();
      window.clearTimeout(resizeTimer);
      document.removeEventListener('visibilitychange', vis);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll);
    };
  }, [kind, version]);

  if (!kind) return null;
  return <canvas ref={canvas} className="ambient" aria-hidden="true" />;
}

function currentPref(): ScenePref {
  const v = document.documentElement.dataset.scene;
  return v === 'night' || v === 'clouds' || v === 'off' ? v : 'auto';
}
