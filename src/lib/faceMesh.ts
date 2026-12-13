import { FaceLandmarker, FilesetResolver, type Classifications } from '@mediapipe/tasks-vision';

const WASM_PATH = '/mediapipe/wasm';
const MODEL_PATH = '/mediapipe/face_landmarker.task';

let landmarkerPromise: Promise<FaceLandmarker> | null = null;
/** The healthy instance; replaced after a graph failure (see detectFrame). */
let active: FaceLandmarker | null = null;
let reloading = false;
let lastTs = 0;

/** Loads the MediaPipe FaceLandmarker once (memoized) from same-origin assets — never a CDN. */
export function loadFaceLandmarker(): Promise<FaceLandmarker> {
  if (!landmarkerPromise) {
    landmarkerPromise = FilesetResolver.forVisionTasks(WASM_PATH).then((fileset) =>
      FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_PATH },
        runningMode: 'VIDEO',
        numFaces: 4, // detect extra faces so MULTIPLE_FACES can be flagged
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: true,
      }),
    ).then((l) => {
      active = l;
      return l;
    });
    landmarkerPromise.catch(() => {
      landmarkerPromise = null;
    });
  }
  return landmarkerPromise;
}

/**
 * A MediaPipe graph that once fails (for example on a zero-sized frame) rejects every
 * later frame, so throw the instance away and load a fresh one in the background.
 */
function recover(broken: FaceLandmarker) {
  if (reloading) return;
  reloading = true;
  if (active === broken) active = null;
  landmarkerPromise = null;
  try {
    broken.close();
  } catch {
    /* already unusable */
  }
  loadFaceLandmarker()
    .catch(() => {})
    .finally(() => {
      reloading = false;
    });
}

export interface FrameDetection {
  faceCount: number;
  yawDeg: number | null;
  pitchDeg: number | null;
  blendshapes: Classifications | null;
}

const toDeg = (rad: number) => (rad * 180) / Math.PI;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/**
 * Decodes yaw/pitch from MediaPipe's column-major 4x4 facialTransformationMatrix
 * (R = Rz(roll)*Ry(yaw)*Rx(pitch) convention). Approximate by design — good enough
 * for a threshold-based "looking away" check, not precise biomechanical pose.
 */
function decodeYawPitch(data: number[]): { yawDeg: number; pitchDeg: number } {
  const yawRad = Math.asin(clamp(-data[2], -1, 1));
  const pitchRad = Math.atan2(data[6], data[10]);
  return { yawDeg: toDeg(yawRad), pitchDeg: toDeg(pitchRad) };
}

/**
 * Runs one frame through the landmarker. Returns null when there is no usable frame
 * (camera still starting, or the model is reloading): callers must skip it rather than
 * treat it as "no face", or a slow camera would be flagged as a violation.
 */
export function detectFrame(landmarker: FaceLandmarker, video: HTMLVideoElement, timestampMs: number): FrameDetection | null {
  const lm = active ?? (reloading ? null : landmarker);
  if (!lm) return null;
  if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null;
  // VIDEO mode needs strictly increasing timestamps.
  const ts = Math.max(timestampMs, lastTs + 1);
  lastTs = ts;
  let result: ReturnType<FaceLandmarker['detectForVideo']>;
  try {
    result = lm.detectForVideo(video, ts);
  } catch {
    recover(lm);
    return null;
  }
  const faceCount = result.faceLandmarks?.length ?? 0;

  const matrix = result.facialTransformationMatrixes?.[0];
  const pose = matrix ? decodeYawPitch(matrix.data) : null;

  return {
    faceCount,
    yawDeg: pose?.yawDeg ?? null,
    pitchDeg: pose?.pitchDeg ?? null,
    blendshapes: result.faceBlendshapes?.[0] ?? null,
  };
}
