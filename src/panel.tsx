// OpenRig Needs you: one card per question or approval an OpenRig agent is waiting on.
import { atom, Badge, Button, Card, EmptyState, Input, plugin, RadioGroup, read, Row, set, Stack, Text, type PanelContext } from 'orca'
import type { Ask, Snapshot } from './protocol'

const snap = atom<Snapshot | null>(null)
const picks = atom<Record<string, string>>({})
const showSettings = atom(false)
const urlDraft = atom('')
const personDraft = atom('')

const waiting = (s: Snapshot) => s.asks.filter((a) => !a.answered).length
const short = (s: string) => (s || '').split('@')[0]
function ago(iso: string): string {
  const t = Date.parse(iso)
  if (!t) return ''
  const s = Math.max(0, Math.round((Date.now() - t) / 1000))
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)}m ago` : `${Math.round(s / 3600)}h ago`
}

// Typed text lives outside panel state: the box keeps its own value, so a fast typist never waits on a re-render.
const typed = new Map<string, string>()
const boxGen = atom<Record<string, number>>({})

// Fire and forget: the worker posts 'needs.changed' with the outcome, so nothing here waits on the request.
function send(a: Ask, args: { questionId?: string; optionId?: string; decision?: string; approve?: boolean }, words: string): void {
  void plugin.request('needs.answer', { qid: a.qid, ...args, words }).catch(() => {})
  if (args.decision) {
    typed.delete(a.qid)
    set(boxGen, { ...read(boxGen), [a.qid]: (read(boxGen)[a.qid] ?? 0) + 1 })
  }
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('needs.changed', (s) => set(snap, s)))
  void plugin.request('needs.get').then((s) => {
    set(snap, s)
    set(urlDraft, s.url)
    set(personDraft, s.person)
  })
}

function AnsweredCard({ a, s }: { a: Ask; s: Snapshot }) {
  const o = s.outcomes[a.qid]
  return (
    <Card title={a.summary || a.qid} description={`${short(a.asker)} asked you · ${ago(a.at)}`}>
      <Badge tone="success">Answered: {o?.words ?? 'done'}</Badge>
    </Card>
  )
}

function AskCard({ a, s }: { a: Ask; s: Snapshot }) {
  const o = s.outcomes[a.qid]
  const busy = o?.state === 'sending'
  const q = a.questions[0]
  const opts = q?.options ?? []
  return (
    <Card title={a.summary || a.qid} description={`${short(a.asker)} asked you · ${ago(a.at)}`}>
      <Stack gap="sm">
        <Row gap="xs">
          <Badge tone={q || !a.approve ? 'warning' : 'accent'}>{q ? 'Decide' : a.approve ? 'Approve' : 'To do'}</Badge>
        </Row>
        {a.body ? <Text size="sm" muted>{a.body.length > 600 ? a.body.slice(0, 600) + '…' : a.body}</Text> : null}
        {q ? <Text size="sm" weight="medium">{q.question ?? q.prompt ?? ''}</Text> : null}
        {opts.length ? (
          <Stack gap="xs">
            <RadioGroup label={q!.question ?? q!.prompt ?? 'Choose'} labelHidden disabled={busy}
              value={read(picks)[a.qid] ?? (opts.find((op) => op.recommended) ?? opts[0]).id}
              onChange={(v) => set(picks, { ...read(picks), [a.qid]: v })}
              options={opts.map((op) => ({ value: op.id, label: op.label, description: op.recommended ? 'Recommended' : undefined }))} />
            <Button size="sm" disabled={busy} onPress={() => {
              const id = read(picks)[a.qid] ?? (opts.find((op) => op.recommended) ?? opts[0]).id
              const op = opts.find((o) => o.id === id)!
              send(a, { questionId: q!.id, optionId: op.id }, op.label)
            }}>Answer</Button>
          </Stack>
        ) : null}
        {a.approve && !q ? <Button size="sm" disabled={busy} onPress={() => send(a, { approve: true }, 'Approved')}>Approve</Button> : null}
        <Row gap="xs">
          <Input key={`reply-${a.qid}-${read(boxGen)[a.qid] ?? 0}`} label="Your answer" labelHidden placeholder="Answer in your own words, then Return" disabled={busy}
            onChange={(v) => { typed.set(a.qid, v) }}
            onSubmit={(v) => { if (v.trim()) send(a, { decision: v.trim() }, v.trim()) }} />
          <Button size="sm" variant="outline" disabled={busy} onPress={() => { const v = (typed.get(a.qid) ?? '').trim(); if (v) send(a, { decision: v }, v) }}>Send</Button>
        </Row>
        {busy ? <Text size="xs" muted>Sending…</Text> : null}
        {o?.state === 'failed' ? <Text size="xs" tone="danger">{o.why}</Text> : null}
      </Stack>
    </Card>
  )
}

export default function Panel() {
  const s = read(snap)
  if (!s) return <Text muted>Reading OpenRig…</Text>
  return (
    <Stack gap="md">
      <Row justify="between">
        <Text weight="semibold">{waiting(s) ? `${waiting(s)} waiting on you` : 'Needs you'}</Text>
        <Row gap="xs">
          <Button size="xs" variant="ghost" onPress={() => { void plugin.request('needs.refresh').catch(() => {}) }}>Refresh</Button>
          <Button size="xs" variant="ghost" onPress={() => set(showSettings, !read(showSettings))}>Settings</Button>
        </Row>
      </Row>
      <Text size="xs" muted>
        {s.ok ? `You: ${s.person || 'the daemon’s person'} · read ${ago(s.readAt ?? '')}` : `Can't reach OpenRig at ${s.url}: ${s.error}`}
      </Text>
      {read(showSettings) ? (
        <Card title="Connection">
          <Stack gap="sm">
            <Input label="OpenRig daemon URL" value={read(urlDraft)} onChange={(v) => set(urlDraft, v)} />
            <Input label="You (person address, blank for the daemon's default)" value={read(personDraft)} onChange={(v) => set(personDraft, v)} />
            <Button size="sm" onPress={() => { void plugin.request('config.set', { url: read(urlDraft), person: read(personDraft) }).catch(() => {}); set(showSettings, false) }}>Save</Button>
          </Stack>
        </Card>
      ) : null}
      {s.ok && !waiting(s) && !s.asks.length ? <EmptyState title="Nothing needs you" description="Questions and approvals from your OpenRig agents show here." icon="check" /> : null}
      {s.asks.map((a) => (a.answered || s.outcomes[a.qid]?.state === 'recorded'
        ? <AnsweredCard key={`done-${a.qid}`} a={a} s={s} />
        : <AskCard key={a.qid} a={a} s={s} />))}
    </Stack>
  )
}
