// The panel <-> worker contract, read by src/panel.tsx and src/worker.ts.
export {}

export type Option = { id: string; label: string; recommended?: boolean }
export type Question = { id: string; question?: string; prompt?: string; options?: Option[] }
export type Ask = {
  qid: string
  asker: string
  summary: string
  body: string
  at: string
  revision: string | null
  approve: boolean
  questions: Question[]
  /** Answered here and kept on screen briefly so the card doesn't vanish under the click. */
  answered?: boolean
}
export type Outcome = { state: 'sending' | 'recorded' | 'failed'; words: string; why?: string }
export type Snapshot = {
  ok: boolean
  error: string | null
  readAt: string | null
  person: string
  url: string
  asks: Ask[]
  outcomes: Record<string, Outcome>
}
export type Config = { url: string; person: string }

declare module 'orca' {
  interface PluginRequests {
    'needs.get': { output: Snapshot }
    'needs.refresh': { output: Snapshot }
    'needs.answer': {
      input: { qid: string; questionId?: string; optionId?: string; decision?: string; approve?: boolean; words: string }
      output: Snapshot
    }
    'config.set': { input: Config; output: Snapshot }
  }
  interface PluginPanelEvents {
    'needs.changed': Snapshot
  }
}
