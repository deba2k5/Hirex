// Records the coding editor's edits so a reviewer can replay how a program was written.
// Each event is [dt, from, to, text, kind]; see server/lib/codeReplay.js for the format.
import type { Transaction, ViewUpdate } from '@uiw/react-codemirror';
import { apiPost, apiPostKeepalive, ApiError } from './api';

export type EditKind = 'i' | 'p' | 'x' | 'd' | 'u' | 's';
export type EditEvent = [number, number, number, string, EditKind];

const FLUSH_MS = 10_000;
const CHUNK_EVENTS = 1500;
const CHUNK_TEXT = 150_000;

export interface Target { questionId: string; language: string }
interface Chunk { questionId: string; language: string; start: number; seq: number; events: EditEvent[] }
interface Track { target: Target; events: EditEvent[]; text: number; seq: number; doc: string | null }

function kindOf(tr: Transaction): EditKind {
  if (tr.isUserEvent('input.paste')) return 'p';
  if (tr.isUserEvent('input.drop')) return 'x';
  if (tr.isUserEvent('undo') || tr.isUserEvent('redo')) return 'u';
  if (tr.isUserEvent('delete')) return 'd';
  if (tr.isUserEvent('input') || tr.isUserEvent('move') || tr.isUserEvent('select')) return 'i';
  return 's';
}

export class CodeRecorder {
  private readonly start = Date.now();
  private tracks = new Map<string, Track>();
  private pending: Chunk[] = [];
  private sending = false;
  private stopped = false;
  private timer: ReturnType<typeof setInterval>;

  constructor(private readonly sessionId: string) {
    this.timer = setInterval(() => void this.flush(), FLUSH_MS);
  }

  /** Feeds one editor update, for the question and language the editor was showing. */
  onUpdate(u: ViewUpdate, target: Target) {
    if (!u.docChanged || this.stopped) return;
    for (const tr of u.transactions) if (tr.docChanged) this.record(tr, target);
  }

  private track(t: Target): Track {
    const key = `${t.questionId}:${t.language}`;
    let tr = this.tracks.get(key);
    if (!tr) { tr = { target: t, events: [], text: 0, seq: 0, doc: null }; this.tracks.set(key, tr); }
    return tr;
  }

  private push(track: Track, e: EditEvent) {
    track.events.push(e);
    track.text += e[3].length;
    if (track.events.length >= CHUNK_EVENTS || track.text >= CHUNK_TEXT) this.seal(track);
  }

  private record(tr: Transaction, target: Target) {
    const track = this.track(target);
    const dt = Date.now() - this.start;
    const kind = kindOf(tr);
    const after = tr.state.doc.toString();
    if (kind === 's') {
      // Set by the app (switching question or language, reset, restore): store the whole text, once.
      if (track.doc !== after) this.push(track, [dt, 0, track.doc?.length ?? 0, after, 's']);
    } else {
      if (track.doc === null) this.push(track, [dt, 0, 0, tr.startState.doc.toString(), 's']);
      // Ranges are in the document before the change; applying them from the end keeps them valid.
      const changes: EditEvent[] = [];
      tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => changes.push([dt, fromA, toA, inserted.toString(), kind]));
      for (const c of changes.reverse()) this.push(track, c);
    }
    track.doc = after;
  }

  private seal(track: Track) {
    if (!track.events.length) return;
    this.pending.push({ ...track.target, start: this.start, seq: track.seq++, events: track.events });
    track.events = [];
    track.text = 0;
  }

  /** Sends everything recorded so far. Failed chunks are kept and retried, in order. */
  async flush() {
    for (const t of this.tracks.values()) this.seal(t);
    if (this.sending) return;
    this.sending = true;
    try {
      while (this.pending.length) {
        const c = this.pending[0];
        try {
          await apiPost('/api/code/replay', { sessionId: this.sessionId, ...c });
        } catch (e) {
          // The attempt is closed or the chunk is refused: nothing more will be accepted, so drop it.
          if (e instanceof ApiError && [400, 404, 409, 413].includes(e.status)) { this.pending.shift(); continue; }
          return; // offline or busy: try again at the next flush
        }
        this.pending.shift();
      }
    } finally {
      this.sending = false;
    }
  }

  /** Best effort while the page closes. */
  flushOnExit() {
    for (const t of this.tracks.values()) this.seal(t);
    for (const c of this.pending.splice(0)) apiPostKeepalive('/api/code/replay', { sessionId: this.sessionId, ...c });
  }

  stop() {
    this.stopped = true;
    clearInterval(this.timer);
  }
}
