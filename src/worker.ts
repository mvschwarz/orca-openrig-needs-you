// OpenRig Needs you for Orca: the worker reads the local OpenRig daemon's Needs you list and records
// answers through the daemon's own answer route, the same one OpenRig Studio and the Herdr window use.
// Reads:  GET /api/attention?kind=action[&view=<person>], GET /api/queue/<id> (for the body and options).
// Writes: POST /api/mission-control/action only (verb answer or approve, as the person).
import type { OrcaWorkerApi } from 'orca/worker'
import type { Ask, Config, Outcome, Snapshot } from './protocol'

const POLL_MS = 5000
const HOLD_MS = 5000
const DEFAULT_URL = 'http://127.0.0.1:7433'
// Rows OpenRig writes for itself (sweeps, checks) aren't questions for a person.
const isSystemRow = (s: string) => /^(Stuck sweep|Checked on |Custody not checked|STUCK SWEEP|Wake escalation)/i.test(s ?? '')

let orcaRef: OrcaWorkerApi
let config: Config = { url: DEFAULT_URL, person: '' }
let snap: Snapshot = { ok: false, error: null, readAt: null, person: '', url: DEFAULT_URL, asks: [], outcomes: {} }
const bodies: Record<string, { body: string; questions: any[] }> = {}
const seen = new Set<string>()
let first = true
let busy = false
// Asks answered from this panel, kept on screen for HOLD_MS after they leave the daemon's list.
const held: Record<string, { ask: Ask; until: number }> = {}

async function getJson(path: string): Promise<any> {
  const r = await fetch(config.url + path, { signal: AbortSignal.timeout(8000) })
  if (!r.ok) throw new Error(`OpenRig answered ${r.status} for ${path.split('?')[0]}`)
  return r.json()
}

async function read(): Promise<void> {
  if (busy) return
  busy = true
  try {
    const view = config.person ? `&view=${encodeURIComponent(config.person)}` : ''
    const a = await getJson(`/api/attention?kind=action${view}`)
    const items: any[] = Array.isArray(a?.items) ? a.items : []
    const asks: Ask[] = []
    for (const x of items) {
      if (x?.kind !== 'action' || typeof x.id !== 'string' || !x.id.startsWith('queue:') || isSystemRow(x.summary)) continue
      const qid = x.id.slice(6)
      if (!bodies[qid]) {
        const row = await getJson(`/api/queue/${encodeURIComponent(qid)}`).catch(() => null)
        bodies[qid] = { body: typeof row?.body === 'string' ? row.body : '', questions: Array.isArray(row?.humanQuestions) ? row.humanQuestions : [] }
      }
      asks.push({
        qid,
        asker: String(x.asker ?? x.source ?? ''),
        summary: String(x.summary ?? ''),
        body: bodies[qid].body,
        at: String(x.at ?? ''),
        revision: x.revision ?? null,
        approve: x.answer?.verb === 'approve',
        questions: bodies[qid].questions
      })
    }
    // A person reading the panel sees who they act as; the daemon names it when no view is set.
    const now = Date.now()
    for (const [qid, h] of Object.entries(held)) {
      if (h.until < now) delete held[qid]
      else if (!asks.some((k) => k.qid === qid)) asks.push({ ...h.ask, answered: true })
    }
    const actingAs = a?.perspective?.actingAs?.person ?? ''
    const fresh = asks.filter((k) => !seen.has(k.qid))
    for (const k of asks) seen.add(k.qid)
    if (!first && fresh.length) {
      const k = fresh[0]
      await orcaRef.host.call('notifications.show', { title: `${short(k.asker)} needs you`, body: k.summary.slice(0, 120) }).catch(() => {})
    }
    first = false
    snap = { ...snap, ok: true, error: null, readAt: new Date().toISOString(), person: config.person || actingAs, url: config.url, asks }
  } catch (e: any) {
    snap = { ...snap, ok: false, error: String(e?.message ?? e), url: config.url }
  } finally {
    busy = false
  }
  await publish()
}

const short = (s: string) => (s || '').split('@')[0]

async function publish(): Promise<void> {
  const n = snap.asks.filter((k) => !k.answered).length
  await orcaRef.host
    .call('statusBar.update', {
      id: 'count',
      text: snap.ok ? (n ? `OpenRig ${n}` : 'OpenRig') : 'OpenRig ?',
      tone: !snap.ok ? 'danger' : n ? 'warning' : 'neutral',
      tooltip: !snap.ok ? `OpenRig: can't reach ${config.url}` : n ? `OpenRig: ${n} waiting on you` : 'OpenRig: nothing needs you'
    })
    .catch(() => {})
  orcaRef.panels.post('needs.changed', snap)
}

async function answer(input: { qid: string; questionId?: string; optionId?: string; decision?: string; approve?: boolean; words: string }): Promise<Snapshot> {
  const ask = snap.asks.find((k) => k.qid === input.qid)
  const set = (o: Outcome) => { snap = { ...snap, outcomes: { ...snap.outcomes, [input.qid]: o } } }
  if (!ask || ask.answered) { set({ state: 'failed', words: input.words, why: 'This ask is no longer open.' }); await publish(); return snap }
  if (snap.outcomes[input.qid]?.state === 'sending') return snap
  set({ state: 'sending', words: input.words })
  await publish()
  try {
    const body: any = {
      verb: input.approve ? 'approve' : 'answer',
      qitemId: input.qid,
      actorSession: snap.person,
      expectedRevision: ask.revision,
      auditNotes: { via: 'orca openrig-needs-you', operationId: `orca-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` }
    }
    if (input.questionId) { body.questionId = input.questionId; body.optionId = input.optionId }
    if (input.decision) {
      body.decision = input.decision
      if (!input.questionId && ask.questions[0]) body.questionId = ask.questions[0].id
    }
    const r = await fetch(config.url + '/api/mission-control/action', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000)
    })
    const j: any = await r.json().catch(() => ({}))
    if (r.ok) {
      set({ state: 'recorded', words: input.words })
      held[input.qid] = { ask, until: Date.now() + HOLD_MS }
    }
    else set({ state: 'failed', words: input.words, why: j?.message ?? j?.error ?? `OpenRig answered ${r.status}; nothing was recorded.` })
  } catch (e: any) {
    set({ state: 'failed', words: input.words, why: `Not confirmed: ${e?.message ?? e}. Check before answering again.` })
  }
  await read()
  return snap
}

export default async function activate(orca: OrcaWorkerApi): Promise<void> {
  orcaRef = orca
  const saved = (await orca.storage.get('config').catch(() => null)) as Config | null
  if (saved && typeof saved.url === 'string') config = { url: saved.url || DEFAULT_URL, person: saved.person ?? '' }
  orca.panels.handle('needs.get', async () => snap)
  orca.panels.handle('needs.refresh', async () => { await read(); return snap })
  orca.panels.handle('needs.answer', answer)
  orca.panels.handle('config.set', async (c: Config) => {
    config = { url: (c.url || DEFAULT_URL).replace(/\/+$/, ''), person: (c.person || '').trim() }
    await orca.storage.set('config', config)
    first = true; seen.clear()
    for (const k of Object.keys(bodies)) delete bodies[k]
    await read()
    return snap
  })
  const timer = setInterval(() => { read().catch((e) => orca.log(`read failed: ${e}`)) }, POLL_MS)
  ;(timer as any).unref?.()
  await read().catch((e) => orca.log(`first read failed: ${e}`))
}
