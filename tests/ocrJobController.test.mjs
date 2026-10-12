import assert from 'node:assert/strict'
import { test } from 'node:test'
import { OCRJobController } from '../src/services/OCRJobController.ts'

test('late completion from job A cannot replace job B', () => {
    const jobs = new OCRJobController()
    const a = jobs.begin('api').job
    jobs.markRunning(a.id)
    const { job: b, replaced } = jobs.begin('tesseract')

    assert.deepEqual(replaced, a)
    assert.equal(jobs.complete(a.id), false)
    assert.equal(jobs.isCurrent(b.id), true)
    assert.equal(jobs.getState(), 'initializing')
    assert.equal(jobs.complete(b.id), true)
    assert.equal(jobs.getState(), 'success')
})

test('twenty start and stop cycles settle at idle without an active job', () => {
    const jobs = new OCRJobController()
    for (let index = 0; index < 20; index++) {
        const job = jobs.begin(index % 2 ? 'api' : 'tesseract').job
        jobs.markRunning(job.id)
        assert.equal(jobs.cancelActive()?.id, job.id)
        assert.equal(jobs.isCurrent(job.id), false)
        jobs.settleCancellation()
    }
    assert.equal(jobs.getState(), 'idle')
    assert.equal(jobs.cancelActive(), null)
})

test('completed jobs do not require resource cancellation when a new job starts', () => {
    const jobs = new OCRJobController()
    const first = jobs.begin('tesseract').job
    jobs.complete(first.id)
    const next = jobs.begin('tesseract')
    assert.equal(next.replaced, null)
})
