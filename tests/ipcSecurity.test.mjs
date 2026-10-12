import assert from 'node:assert/strict'
import test from 'node:test'
import { canUseIpc } from '../electron/ipc/security.ts'

const context = overrides => ({
    senderId: 10,
    senderFrameId: 1,
    mainFrameId: 1,
    mainWindowSenderId: 10,
    overlaySenderIds: new Set([20, 21]),
    ...overrides,
})

test('main capability accepts only the main window main frame', () => {
    assert.equal(canUseIpc('main', context({})), true)
    assert.equal(canUseIpc('main', context({ senderId: 20 })), false)
    assert.equal(canUseIpc('main', context({ senderFrameId: 99 })), false)
})

test('overlay capability accepts registered overlays and rejects stale or nested frames', () => {
    assert.equal(canUseIpc('overlay', context({ senderId: 20 })), true)
    assert.equal(canUseIpc('overlay', context({ senderId: 22 })), false)
    assert.equal(canUseIpc('overlay', context({ senderId: 20, senderFrameId: 2 })), false)
})
