// Added for Mistwarden on 2027-01-01.
// ============================================
// The weather on the map (weatherShader.ts), between the ground and the tokens. One canvas, drawn every frame while the map
// is on screen; a hidden tab gets no frames. A viewer who asked for less motion gets one still, thin picture without lightning.
// A storm's lightning is a canvas of its own that brightens the ground under it, on the page only while it flashes.
// ============================================

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import type { Box, Weather, WeatherKind } from '@/utils/weather';
import { createWeather, lightningAt, lightningMask, shelterMask } from './weatherShader';

export interface WeatherLayerProps {
  weather: Weather & { kind: WeatherKind };
  zoom: number;
  pan: { x: number; y: number };
  /** The map's size in map pixels. */
  map: { width: number; height: number };
  /** No weather falls inside these, in map pixels. */
  sheltered: readonly Box[];
}

/** Weather is soft: more than 1.5 canvas pixels per CSS pixel costs fill rate for nothing seen. */
const MAX_SCALE = 1.5;
/** The still picture: its second, and how dense it is beside the moving one. */
const STILL = { time: 4, density: 0.3 };

export default function WeatherLayer(props: WeatherLayerProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const flashRef = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  const wake = useRef(() => {});
  const reduced = useReducedMotion();
  // Counted up when the browser gives back a graphics context it had taken away: everything on it is built anew.
  const [context, setContext] = useState(0);

  useLayoutEffect(() => {
    latest.current = props;
    wake.current();
  });

  useEffect(() => {
    const canvas = ref.current, flashBox = flashRef.current;
    const engine = canvas && createWeather(canvas);
    if (!canvas || !flashBox || !engine) return;
    let frame = 0, shelterKey = '', light: HTMLCanvasElement | null = null;
    const draw = (ms: number) => {
      frame = 0;
      const { weather, zoom, pan, map, sheltered } = latest.current;
      const key = JSON.stringify([map, sheltered]);
      if (!light || key !== shelterKey) {
        shelterKey = key;
        engine.setShelter(shelterMask(map, sheltered));
        light = lightningMask(map, sheltered);
        light.className = 'absolute left-0 top-0 origin-top-left';
        flashBox.replaceChildren(light);
      }
      const scale = Math.min(window.devicePixelRatio || 1, MAX_SCALE);
      const { clientWidth, clientHeight } = canvas;
      const width = Math.round(clientWidth * scale), height = Math.round(clientHeight * scale);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      // By the clock, so that the whole table sees the same lightning.
      const time = reduced ? STILL.time : (performance.timeOrigin + ms) / 1000;
      const flash = reduced || weather.kind !== 'storm' ? 0 : lightningAt(time);
      engine.draw({ weather: reduced ? { ...weather, density: weather.density * STILL.density } : weather, zoom, pan, map, scale, time, flash });
      flashBox.style.display = flash > 0.01 ? '' : 'none';
      flashBox.style.opacity = String(flash);
      light.style.transform = `translate(${pan.x}px, ${pan.y}px) scale(${(map.width * zoom) / light.width}, ${(map.height * zoom) / light.height})`;
      // Asleep with no map in sight, until the view changes (the layout effect above) or the window does.
      const inSight = pan.x < clientWidth && pan.y < clientHeight && pan.x + map.width * zoom > 0 && pan.y + map.height * zoom > 0;
      if (!reduced && inSight) frame = requestAnimationFrame(draw);
    };
    wake.current = () => { frame ||= requestAnimationFrame(draw); };
    wake.current();
    const resized = new ResizeObserver(() => wake.current());
    resized.observe(canvas);
    const lost = (e: Event) => {
      e.preventDefault(); // Asks for it back.
      cancelAnimationFrame(frame);
      wake.current = () => {};
    };
    const restored = () => setContext((n) => n + 1);
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);
    return () => {
      wake.current = () => {};
      cancelAnimationFrame(frame);
      resized.disconnect();
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
      // Its pictures are on the graphics card, which the browser frees only once it collects the canvas: gone from
      // the page, it gives them back now. Still in the page, this only starts again, on the same context.
      setTimeout(() => { if (!canvas.isConnected) engine.gl.getExtension('WEBGL_lose_context')?.loseContext(); });
    };
  }, [reduced, context]);

  return (
    <>
      <canvas ref={ref} aria-hidden="true" data-weather={props.weather.kind} className="pointer-events-none absolute inset-0 size-full" />
      <div ref={flashRef} aria-hidden="true" style={{ display: 'none' }} className="pointer-events-none absolute inset-0 overflow-hidden mix-blend-soft-light" />
    </>
  );
}
