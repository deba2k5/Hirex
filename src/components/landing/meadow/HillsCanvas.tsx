import { useEffect, useRef, useState } from 'react';
import { MEADOW } from './assets';

const VERT = 'attribute vec2 p;varying vec2 v;void main(){v=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}';
/** Drops the blue backdrop, then caps leftover blue so grass edges carry no halo. */
const FRAG = `precision mediump float;varying vec2 v;uniform sampler2D a,b;uniform float m;
void main(){vec3 c=mix(texture2D(a,v).rgb,texture2D(b,v).rgb,m);
float hi=max(c.r,c.g);float k=1.-smoothstep(.03,.26,c.b-hi);
c.b=min(c.b,hi);gl_FragColor=vec4(c*k,k);}`;

const FADE = 0.5; // seconds of cross-fade that hide the loop point

/** The hero hills: a blue-screen video keyed in WebGL, with a still until it plays and an SVG if neither can load. */
export default function HillsCanvas({ still }: { still: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [painted, setPainted] = useState(false);

  useEffect(() => {
    const canvas = ref.current;
    const gl = canvas?.getContext('webgl', { alpha: true, premultipliedAlpha: true });
    if (!canvas || !gl) return;

    const program = gl.createProgram()!;
    ([[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const).forEach(([type, src]) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(program, s);
    });
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const p = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    const mixAt = gl.getUniformLocation(program, 'm');
    [0, 1].forEach((i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.uniform1i(gl.getUniformLocation(program, i ? 'b' : 'a'), i);
    });
    const upload = (unit: number, src: TexImageSource) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, src);
    };
    const draw = (mix: number) => {
      gl.uniform1f(mixAt, mix);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      setPainted(true);
    };
    const fit = () => {
      canvas.width = Math.min(2206, Math.round(canvas.clientWidth * Math.min(devicePixelRatio, 2)));
      canvas.height = Math.round((canvas.width * 9) / 21);
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    fit();

    let playing = false;
    let dead = false;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    const drawStill = () => {
      if (dead || playing || !image.naturalWidth) return;
      // shrink first: the source can be larger than some phones' texture limit
      const c = document.createElement('canvas');
      c.width = 2048;
      c.height = Math.round((2048 * image.naturalHeight) / image.naturalWidth);
      c.getContext('2d')?.drawImage(image, 0, 0, c.width, c.height);
      upload(0, c);
      draw(0);
    };
    image.onload = drawStill;
    // the still is large (about 8 MB), so fetch it only when the video cannot play: reduced motion, an error,
    // autoplay refused, or no frame after a few seconds. Until then the SVG hills stand in.
    let stillAsked = false;
    const askStill = () => {
      if (stillAsked || dead || playing) return;
      stillAsked = true;
      image.src = MEADOW.hillsStill;
    };
    if (still) askStill();
    const onResize = () => { fit(); drawStill(); };
    window.addEventListener('resize', onResize);

    let raf = 0;
    let stillTimer = 0;
    let videos: HTMLVideoElement[] = [];
    let watch: IntersectionObserver | undefined;
    if (!still) {
      videos = [0, 1].map(() => {
        const v = document.createElement('video');
        v.muted = true;
        v.playsInline = true;
        v.crossOrigin = 'anonymous';
        v.preload = 'auto';
        v.src = MEADOW.hillsVideo;
        v.addEventListener('error', askStill);
        return v;
      });
      stillTimer = window.setTimeout(askStill, 4000);
      let on = 0;
      const frame = () => {
        raf = requestAnimationFrame(frame);
        const now = videos[on];
        const next = videos[1 - on];
        if (now.readyState < 2) return;
        const left = now.duration - now.currentTime;
        let mix = 0;
        if (left < FADE) {
          if (next.paused) { next.currentTime = 0; void next.play().catch(() => undefined); }
          if (next.readyState >= 2) { upload(1, next); mix = 1 - Math.max(0, left) / FADE; }
        }
        playing = true;
        upload(0, now);
        draw(mix);
        if (now.ended || left <= 0.02) { now.pause(); on = 1 - on; }
      };
      watch = new IntersectionObserver(([entry]) => {
        cancelAnimationFrame(raf);
        if (entry.isIntersecting) {
          // autoplay can be refused (battery saver): the still stays up
          videos[on].play().then(() => { if (!dead) { cancelAnimationFrame(raf); frame(); } }).catch(askStill);
        } else videos.forEach((v) => v.pause());
      });
      watch.observe(canvas);
    }
    return () => {
      dead = true;
      window.clearTimeout(stillTimer);
      cancelAnimationFrame(raf);
      watch?.disconnect();
      window.removeEventListener('resize', onResize);
      videos.forEach((v) => { v.pause(); v.removeAttribute('src'); v.load(); });
    };
  }, [still]);

  return (
    <div className="mw-hills" aria-hidden="true">
      {!painted && (
        <svg viewBox="0 0 2100 900" preserveAspectRatio="none">
          <defs>
            <linearGradient id="mw-g" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#a5cf4a" /><stop offset=".5" stopColor="#3f9423" /><stop offset="1" stopColor="#0d4d12" /></linearGradient>
          </defs>
          <path fill="url(#mw-g)" d="M0 255C400 270 600 390 830 390 1000 300 1180 330 1330 395 1600 390 1800 270 2100 240V900H0Z" />
          <path fill="url(#mw-g)" opacity=".85" d="M0 420C500 410 900 540 1400 545 1700 530 1900 480 2100 470V900H0Z" />
        </svg>
      )}
      <canvas ref={ref} style={{ opacity: painted ? 1 : 0 }} />
    </div>
  );
}
