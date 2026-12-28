import { useEffect, useId, useRef } from 'react';
import { useReducedMotion } from 'framer-motion';
import {
  AVA_EYE_L_LOWER, AVA_EYE_L_UPPER, AVA_EYE_R_LOWER, AVA_EYE_R_UPPER, AVA_H, AVA_JAW,
  AVA_LIP_LOWER_INNER, AVA_LIP_UPPER_INNER, AVA_MOUTH_L, AVA_MOUTH_R, AVA_W,
} from '../avaFace';

/** Shared, mutable voice state the avatar reads every frame (no React re-renders). */
export interface VoiceEnergy {
  speaking: boolean;
  /** 0..1 pulse set on each spoken word, decays in the avatar loop. */
  kick: number;
  /** 0..1 microphone level while the candidate talks. */
  level: number;
}

const SRC = '/interview/ava.webp';
/** How far the lower face drops at full mouth opening, in image pixels (scaled to the width of her mouth). */
const JAW_PX = (AVA_MOUTH_R[0] - AVA_MOUTH_L[0]) * 0.09;
const pts = (list: [number, number][]) => list.map(([x, y]) => `${x},${y}`).join(' ');
const JAW_POLY = pts([AVA_MOUTH_L, ...AVA_LIP_LOWER_INNER, AVA_MOUTH_R, ...AVA_JAW]);
/** Eye openings: along the upper lid, then back along the lower lid. */
const eyePoly = (upper: [number, number][], lower: [number, number][]) => pts([...upper, ...[...lower].reverse()]);
const EYE_L_POLY = eyePoly(AVA_EYE_L_UPPER, AVA_EYE_L_LOWER);
const EYE_R_POLY = eyePoly(AVA_EYE_R_UPPER, AVA_EYE_R_LOWER);
const opening = (upper: [number, number][], lower: [number, number][]) => Math.max(...upper.map(([, y], i) => (lower[i]?.[1] ?? y) - y));
/** How far the skin above each eye slides down to close it: the taller opening plus a little overlap. */
const LID_PX = Math.max(opening(AVA_EYE_L_UPPER, AVA_EYE_L_LOWER), opening(AVA_EYE_R_UPPER, AVA_EYE_R_LOWER)) * 1.1;
const BLINK_MS = 210;

/** Pseudo-random but smooth syllable rhythm. */
const syllable = (t: number) => {
  const a = Math.abs(Math.sin(t * 11.3 + Math.sin(t * 3.1) * 1.7));
  const b = Math.abs(Math.sin(t * 7.7 + 1.3));
  return Math.min(1, a * 0.75 + b * 0.35);
};

function mouthPath(open: number) {
  const dy = open * JAW_PX * 0.92;
  const up = AVA_LIP_UPPER_INNER.map(([x, y]) => `${x},${y}`).join(' L');
  const low = [...AVA_LIP_LOWER_INNER].reverse().map(([x, y], i, arr) => {
    // the corners stay put; the middle of the lip drops the most
    const k = Math.sin((i / (arr.length - 1)) * Math.PI);
    return `${x},${(y + dy * (0.35 + 0.65 * k)).toFixed(1)}`;
  }).join(' L');
  return `M${up} L${low} Z`;
}

/** Lid position for a blink that started `ms` ago: a quick close, a slower open. */
const blinkAt = (ms: number) => {
  const p = ms / BLINK_MS;
  if (p <= 0 || p >= 1) return 0;
  return p < 0.35 ? p / 0.35 : 1 - (p - 0.35) / 0.65;
};

interface Props {
  energy: React.MutableRefObject<VoiceEnergy>;
  mode: 'speaking' | 'listening' | 'thinking' | 'idle';
  className?: string;
}

/**
 * The interviewer: her portrait with the jaw and mouth driven by the speech rhythm, a natural blink every few
 * seconds. The whole photo stays in frame and still, so only her face moves. Face geometry comes from MediaPipe
 * landmarks of the photo (see avaFace.ts).
 */
export default function AvaAvatar({ energy, className = '' }: Props) {
  const reduce = useReducedMotion();
  const uid = useId().replace(/:/g, '');
  const jawRef = useRef<SVGGElement>(null);
  const mouthRef = useRef<SVGPathElement>(null);
  const lidRefs = useRef<(SVGImageElement | null)[]>([]);

  useEffect(() => {
    let raf = 0;
    let open = 0;
    let nextBlink = performance.now() + 1800 + Math.random() * 2500;
    let blinkStart = -1;
    const loop = (now: number) => {
      const t = now / 1000;
      const e = energy.current;
      e.kick *= 0.9;
      const target = e.speaking && !reduce ? (0.25 + 0.75 * syllable(t)) * (0.55 + 0.45 * Math.min(1, e.kick + 0.3)) : 0;
      open += (target - open) * (target > open ? 0.45 : 0.3);
      if (open < 0.004) open = 0;

      let lid = 0;
      if (!reduce) {
        if (blinkStart < 0 && now >= nextBlink) blinkStart = now;
        if (blinkStart >= 0) {
          lid = blinkAt(now - blinkStart);
          if (now - blinkStart >= BLINK_MS) {
            blinkStart = -1;
            // now and then a double blink, otherwise every 2–6 seconds
            nextBlink = now + (Math.random() < 0.15 ? 160 : 2000 + Math.random() * 4000);
          }
        }
      }

      if (jawRef.current) jawRef.current.setAttribute('transform', `translate(0 ${(open * JAW_PX).toFixed(2)})`);
      if (mouthRef.current) {
        mouthRef.current.setAttribute('d', mouthPath(open));
        mouthRef.current.setAttribute('opacity', open > 0.02 ? '0.94' : '0');
      }
      for (const el of lidRefs.current) {
        if (!el) continue;
        el.setAttribute('visibility', lid > 0.02 ? 'visible' : 'hidden');
        el.setAttribute('transform', `translate(0 ${(lid * LID_PX).toFixed(2)})`);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [energy, reduce]);

  return (
    <svg viewBox={`0 0 ${AVA_W} ${AVA_H}`} preserveAspectRatio="xMidYMid meet" className={className} role="img" aria-label="Ava, your AI interviewer">
      <defs>
        <filter id={`${uid}-soft`} x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation="2" />
        </filter>
        <mask id={`${uid}-jaw`} maskUnits="userSpaceOnUse" x="0" y="0" width={AVA_W} height={AVA_H}>
          <polygon points={JAW_POLY} fill="#fff" filter={`url(#${uid}-soft)`} />
        </mask>
        <filter id={`${uid}-lid`} x="-20%" y="-40%" width="140%" height="180%">
          <feGaussianBlur stdDeviation=".9" />
        </filter>
        <mask id={`${uid}-eye-l`} maskUnits="userSpaceOnUse" x="0" y="0" width={AVA_W} height={AVA_H}>
          <polygon points={EYE_L_POLY} fill="#fff" filter={`url(#${uid}-lid)`} />
        </mask>
        <mask id={`${uid}-eye-r`} maskUnits="userSpaceOnUse" x="0" y="0" width={AVA_W} height={AVA_H}>
          <polygon points={EYE_R_POLY} fill="#fff" filter={`url(#${uid}-lid)`} />
        </mask>
      </defs>
      <g>
        <image href={SRC} width={AVA_W} height={AVA_H} />
        <path ref={mouthRef} d={mouthPath(0)} fill="#1a0c0e" opacity="0" />
        <g ref={jawRef} mask={`url(#${uid}-jaw)`}>
          <image href={SRC} width={AVA_W} height={AVA_H} />
        </g>
        {/* blinks: the skin above each eye slides down over the opening */}
        <g mask={`url(#${uid}-eye-l)`}>
          <image ref={(el) => { lidRefs.current[0] = el; }} href={SRC} width={AVA_W} height={AVA_H} visibility="hidden" />
        </g>
        <g mask={`url(#${uid}-eye-r)`}>
          <image ref={(el) => { lidRefs.current[1] = el; }} href={SRC} width={AVA_W} height={AVA_H} visibility="hidden" />
        </g>
      </g>
    </svg>
  );
}
