import { useEffect, useRef } from 'react';
import { useReducedMotion } from 'framer-motion';
import {
  AVA_EYE_CYBER, AVA_FACE_CENTER, AVA_H, AVA_JAW, AVA_LIP_LOWER_INNER, AVA_LIP_UPPER_INNER, AVA_MOUTH_L, AVA_MOUTH_R, AVA_W,
} from '../avaFace';

/** Shared, mutable voice state the avatar reads every frame (no React re-renders). */
export interface VoiceEnergy {
  speaking: boolean;
  /** 0..1 pulse set on each spoken word, decays in the avatar loop. */
  kick: number;
  /** 0..1 microphone level while the candidate talks. */
  level: number;
}

const JAW_PX = 13; // how far the lower face drops at full mouth opening, in image pixels
const pts = (list: [number, number][]) => list.map(([x, y]) => `${x},${y}`).join(' ');
const JAW_POLY = pts([AVA_MOUTH_L, ...AVA_LIP_LOWER_INNER, AVA_MOUTH_R, ...AVA_JAW]);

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

interface Props {
  energy: React.MutableRefObject<VoiceEnergy>;
  mode: 'speaking' | 'listening' | 'thinking' | 'idle';
  className?: string;
}

/**
 * The interviewer: the portrait with its jaw and mouth driven by the speech rhythm, the cybernetic eye glowing
 * while she talks, and a slow idle sway. Face geometry comes from MediaPipe landmarks of the portrait.
 */
export default function AvaAvatar({ energy, mode, className = '' }: Props) {
  const reduce = useReducedMotion();
  const headRef = useRef<SVGGElement>(null);
  const jawRef = useRef<SVGGElement>(null);
  const mouthRef = useRef<SVGPathElement>(null);
  const eyeRef = useRef<SVGCircleElement>(null);
  const eyeCoreRef = useRef<SVGCircleElement>(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;

  useEffect(() => {
    let raf = 0;
    let open = 0;
    let glow = 0.4;
    const [fx, fy] = AVA_FACE_CENTER;
    const loop = (now: number) => {
      const t = now / 1000;
      const e = energy.current;
      e.kick *= 0.9;
      const target = e.speaking && !reduce ? (0.25 + 0.75 * syllable(t)) * (0.55 + 0.45 * Math.min(1, e.kick + 0.3)) : 0;
      open += (target - open) * (target > open ? 0.45 : 0.3);
      if (open < 0.004) open = 0;

      const m = modeRef.current;
      const glowTarget = m === 'speaking' ? 0.75 + 0.25 * syllable(t * 0.7) : m === 'thinking' ? 0.45 + 0.35 * Math.abs(Math.sin(t * 3)) : m === 'listening' ? 0.5 + e.level * 0.5 : 0.35;
      glow += (glowTarget - glow) * 0.12;

      if (jawRef.current) jawRef.current.setAttribute('transform', `translate(0 ${(open * JAW_PX).toFixed(2)})`);
      if (mouthRef.current) {
        mouthRef.current.setAttribute('d', mouthPath(open));
        mouthRef.current.setAttribute('opacity', open > 0.02 ? '0.94' : '0');
      }
      if (eyeRef.current) eyeRef.current.setAttribute('opacity', (glow * 0.85).toFixed(3));
      if (eyeCoreRef.current) eyeCoreRef.current.setAttribute('opacity', (0.35 + glow * 0.65).toFixed(3));
      if (headRef.current && !reduce) {
        const sway = Math.sin(t * 0.55) * 0.35 + (m === 'listening' ? Math.sin(t * 1.4) * 0.25 : 0);
        const bob = Math.sin(t * 0.9) * 1.6 + open * 1.4;
        headRef.current.setAttribute('transform', `translate(0 ${bob.toFixed(2)}) rotate(${sway.toFixed(3)} ${fx} ${fy})`);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [energy, reduce]);

  const [ex, ey] = AVA_EYE_CYBER;
  return (
    <svg viewBox={`0 170 ${AVA_W} 940`} preserveAspectRatio="xMidYMid slice" className={className} role="img" aria-label="Ava, your interviewer">
      <defs>
        <filter id="ava-soft" x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation="2.4" />
        </filter>
        <mask id="ava-jaw" maskUnits="userSpaceOnUse" x="0" y="0" width={AVA_W} height={AVA_H}>
          <polygon points={JAW_POLY} fill="#fff" filter="url(#ava-soft)" />
        </mask>
        <radialGradient id="ava-eye" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#bfe6ff" stopOpacity="1" />
          <stop offset=".35" stopColor="#3fa9ff" stopOpacity=".8" />
          <stop offset="1" stopColor="#1e6dff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="ava-fade" x1="0" x2="0" y1="0" y2="1">
          <stop offset=".62" stopColor="#070708" stopOpacity="0" />
          <stop offset="1" stopColor="#070708" stopOpacity=".92" />
        </linearGradient>
      </defs>
      <g ref={headRef}>
        <image href="/interview/ava.webp" width={AVA_W} height={AVA_H} />
        <path ref={mouthRef} d={mouthPath(0)} fill="#1a0c0e" opacity="0" />
        <g ref={jawRef} mask="url(#ava-jaw)">
          <image href="/interview/ava.webp" width={AVA_W} height={AVA_H} />
        </g>
        <circle ref={eyeRef} cx={ex} cy={ey} r="58" fill="url(#ava-eye)" style={{ mixBlendMode: 'screen' }} opacity=".3" />
        <circle ref={eyeCoreRef} cx={ex} cy={ey} r="9" fill="#e6f5ff" style={{ mixBlendMode: 'screen' }} opacity=".5" />
      </g>
      <rect x="0" y="170" width={AVA_W} height="940" fill="url(#ava-fade)" />
    </svg>
  );
}
