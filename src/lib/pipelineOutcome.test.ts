import assert from 'node:assert/strict'
import test from 'node:test'
import { emptyPipelineOutcome, NO_LEADS_MESSAGE } from './pipelineOutcome.ts'

test('zero suitable companies is a completed search, not a system error', () => {
  const outcome = emptyPipelineOutcome()

  assert.equal(outcome.job.status, 'done')
  assert.equal(outcome.job.stage, 'done')
  assert.equal(outcome.job.totalFound, 0)
  assert.equal(outcome.job.added, 0)
  assert.equal(outcome.job.error, undefined)
  assert.equal(outcome.job.message, NO_LEADS_MESSAGE)
  assert.deepEqual(outcome.completion, { status: 'done', found: 0, added: 0 })
})
