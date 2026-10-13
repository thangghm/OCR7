import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
    findCaptureSourceByDisplayId,
    mapDipSelectionToThumbnail,
} from '../shared/captureGeometry.ts'

test('maps a DIP selection to the actual mixed-DPI thumbnail dimensions', () => {
    assert.deepEqual(
        mapDipSelectionToThumbnail(
            { x: 100, y: 50, width: 400, height: 200 },
            { width: 1920, height: 1080 },
            { width: 2880, height: 1620 },
        ),
        { x: 150, y: 75, width: 600, height: 300 },
    )
})

test('rounds fractional scale boundaries outward without exceeding the thumbnail', () => {
    assert.deepEqual(
        mapDipSelectionToThumbnail(
            { x: 1, y: 1, width: 2, height: 2 },
            { width: 3, height: 3 },
            { width: 5, height: 5 },
        ),
        { x: 1, y: 1, width: 4, height: 4 },
    )
})

test('rejects out-of-bounds regions and empty capture images', () => {
    assert.throws(() => mapDipSelectionToThumbnail(
        { x: 90, y: 0, width: 20, height: 10 },
        { width: 100, height: 100 },
        { width: 100, height: 100 },
    ), /outside/)
    assert.throws(() => mapDipSelectionToThumbnail(
        { x: 0, y: 0, width: 10, height: 10 },
        { width: 100, height: 100 },
        { width: 0, height: 100 },
    ), /empty/)
})

test('selects a desktop source only by stable display identity', () => {
    const sources = [{ display_id: '200', name: 'second' }, { display_id: '100', name: 'first' }]
    assert.equal(findCaptureSourceByDisplayId(sources, '100')?.name, 'first')
    assert.equal(findCaptureSourceByDisplayId(sources, '999'), null)
})
