// The editor's edit recorder, fed real CodeMirror transactions, must produce a timeline that replays to the
// exact document: paste, typing, multi-cursor edits, undo, a language switch and a page reload.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorSelection, EditorState, type Transaction } from '@codemirror/state';

const sent: Array<Record<string, unknown>> = [];
vi.mock('@/lib/api', () => ({
  ApiError: class ApiError extends Error { constructor(public status: number, m: string) { super(m); } },
  apiPost: vi.fn(async (_path: string, body: Record<string, unknown>) => { sent.push(body); return { ok: true }; }),
  apiPostKeepalive: vi.fn((_path: string, body: Record<string, unknown>) => { sent.push(body); }),
}));

const { CodeRecorder } = await import('@/lib/codeRecorder');
const feed = (r: InstanceType<typeof CodeRecorder>, tr: Transaction, target = { questionId: 'q1', language: 'Python' }) => r.onUpdate({ docChanged: true, transactions: [tr] } as any, target);

type Ev = [number, number, number, string, string];
function replay(chunks: Array<Record<string, unknown>>, questionId = 'q1', language = 'Python') {
  const evs = chunks.filter((c) => c.questionId === questionId && c.language === language)
    .sort((a, b) => (a.start as number) - (b.start as number) || (a.seq as number) - (b.seq as number))
    .flatMap((c) => c.events as Ev[]);
  let doc = '';
  for (const [, from, to, text, kind] of evs) doc = kind === 's' ? text : doc.slice(0, from) + text + doc.slice(Math.max(to, from));
  return { doc, kinds: evs.map((e) => e[4]) };
}

describe('CodeRecorder', () => {
  beforeEach(() => { sent.length = 0; });

  it('replays typing, pasting, multi-cursor edits and deletes to the same document', async () => {
    const r = new CodeRecorder('s1');
    let state = EditorState.create({ doc: 'def solve(s):\n    pass\n' });
    const step = (spec: Parameters<EditorState['update']>[0]) => { const tr = state.update(spec); feed(r, tr); state = tr.state; };
    step({ changes: { from: 18, to: 22, insert: 'return 1' }, userEvent: 'input.type' });
    step({ changes: { from: state.doc.length, insert: 'print(solve(input()))\n' }, userEvent: 'input.paste' });
    step({ selection: EditorSelection.create([EditorSelection.cursor(0), EditorSelection.cursor(14)]), changes: [{ from: 0, insert: '# a\n' }, { from: 14, insert: '    # b\n' }], userEvent: 'input.type' });
    step({ changes: { from: 0, to: 4 }, userEvent: 'delete.backward' });
    await r.flush();
    r.stop();
    const { doc, kinds } = replay(sent);
    expect(doc).toBe(state.doc.toString());
    expect(kinds[0]).toBe('s'); // the starting text
    expect(kinds).toContain('p');
    expect(kinds.at(-1)).toBe('d');
  });

  it('files a language switch under the new language and survives a reload', async () => {
    const r = new CodeRecorder('s1');
    let state = EditorState.create({ doc: '' });
    const step = (spec: Parameters<EditorState['update']>[0], target?: { questionId: string; language: string }) => { const tr = state.update(spec); feed(r, tr, target); state = tr.state; };
    step({ changes: { from: 0, insert: 'x = 1\n' }, userEvent: 'input.type' });
    const java = { questionId: 'q1', language: 'Java' };
    step({ changes: { from: 0, to: state.doc.length, insert: 'class Main {}\n' } }, java); // the app swaps the document
    step({ changes: { from: 12, insert: ' ' }, userEvent: 'input.type' }, java);
    step({ changes: { from: 0, to: state.doc.length, insert: 'x = 1\n' } }); // back to Python: already recorded, not stored again
    step({ changes: { from: 6, insert: 'y = 2\n' }, userEvent: 'input.type' });
    step({ changes: { from: 0, to: 6 } , userEvent: 'undo' });
    r.flushOnExit();
    r.stop();
    expect(replay(sent).doc).toBe('y = 2\n');
    expect(replay(sent, 'q1', 'Java').doc).toBe('class Main { }\n');
    expect(replay(sent).kinds.filter((k) => k === 's').length).toBe(1);

    // After a reload a new recorder starts; its first edit stores the restored text in full.
    const before = sent.length;
    await new Promise((res) => setTimeout(res, 5));
    const r2 = new CodeRecorder('s1');
    let s2 = EditorState.create({ doc: 'restored()\n' });
    const tr = s2.update({ changes: { from: 0, insert: 'z = 3\n' }, userEvent: 'input.type' });
    feed(r2, tr); s2 = tr.state;
    await r2.flush();
    r2.stop();
    expect(sent.length).toBeGreaterThan(before);
    expect(replay(sent).doc).toBe('z = 3\nrestored()\n');
  });

  it('keeps a chunk that failed for a network reason and sends it later', async () => {
    const api = await import('@/lib/api');
    const post = vi.mocked(api.apiPost);
    post.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const r = new CodeRecorder('s1');
    const state = EditorState.create({ doc: '' });
    feed(r, state.update({ changes: { from: 0, insert: 'a' }, userEvent: 'input.type' }));
    await r.flush();
    expect(sent.length).toBe(0);
    await r.flush();
    r.stop();
    expect(replay(sent).doc).toBe('a');
  });
});
