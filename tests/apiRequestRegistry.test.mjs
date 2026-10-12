import assert from 'node:assert/strict'
import { test } from 'node:test'
import { APIRequestRegistry } from '../electron/services/APIRequestRegistry.ts'

test('request cancellation is scoped to renderer owner and job', () => {
    const registry = new APIRequestRegistry()
    const ownerA = registry.start(1, 'shared-job')
    const ownerB = registry.start(2, 'shared-job')

    assert.equal(registry.cancel(1, 'shared-job'), true)
    assert.equal(ownerA.signal.aborted, true)
    assert.equal(ownerB.signal.aborted, false)
    assert.equal(registry.size, 1)
})

test('restarting the same owner job aborts the replaced controller', () => {
    const registry = new APIRequestRegistry()
    const first = registry.start(1, 'job')
    const second = registry.start(1, 'job')
    registry.finish(1, 'job', first)

    assert.equal(first.signal.aborted, true)
    assert.equal(second.signal.aborted, false)
    assert.equal(registry.size, 1)
    registry.finish(1, 'job', second)
    assert.equal(registry.size, 0)
})

test('renderer teardown cancels every owned request without touching another renderer', () => {
    const registry = new APIRequestRegistry()
    const owned = [registry.start(7, 'a'), registry.start(7, 'b')]
    const other = registry.start(8, 'a')
    registry.cancelOwner(7)

    assert.equal(owned.every(controller => controller.signal.aborted), true)
    assert.equal(other.signal.aborted, false)
    assert.equal(registry.size, 1)
})
