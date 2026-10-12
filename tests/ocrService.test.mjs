import assert from 'node:assert/strict'
import { test } from 'node:test'
import { OCRService, OCR_CANCELLED_MESSAGE } from '../src/services/OCRService.ts'

function deferred() {
    let resolve
    let reject
    const promise = new Promise((res, rej) => { resolve = res; reject = rej })
    return { promise, resolve, reject }
}

function result(text = 'Fixture result') {
    return { data: { text, confidence: 98 } }
}

test('same-language calls reuse one initialized worker', async () => {
    let creations = 0
    const worker = { recognize: async () => result(), terminate: async () => {} }
    const service = new OCRService(async () => { creations++; return worker })
    await service.recognize('image-a', undefined, 'eng')
    await service.recognize('image-b', undefined, 'eng')
    assert.equal(creations, 1)
    assert.equal(service.isReady(), true)
})

test('concurrent same-language initialization is single-flight', async () => {
    const creation = deferred()
    let creations = 0
    const worker = { recognize: async () => result(), terminate: async () => {} }
    const service = new OCRService(() => { creations++; return creation.promise })
    const first = service.initializeWorker('eng')
    const second = service.initializeWorker('eng')
    creation.resolve(worker)

    await Promise.all([first, second])
    assert.equal(creations, 1)
    assert.equal(service.isReady(), true)
})

test('cancelling during initialization terminates the late worker', async () => {
    const creation = deferred()
    let terminations = 0
    const worker = { recognize: async () => result(), terminate: async () => { terminations++ } }
    const service = new OCRService(() => creation.promise)
    const recognition = service.recognize('image', undefined, 'eng')
    const cancellation = service.terminate()
    creation.resolve(worker)

    await assert.rejects(recognition, new RegExp(OCR_CANCELLED_MESSAGE))
    await cancellation
    assert.equal(terminations, 1)
    assert.equal(service.isReady(), false)
})

test('cancelling recognition rejects a late result and terminates its worker', async () => {
    const recognitionResult = deferred()
    let terminations = 0
    const worker = {
        recognize: () => recognitionResult.promise,
        terminate: async () => { terminations++ },
    }
    const service = new OCRService(async () => worker)
    const recognition = service.recognize('image', undefined, 'eng')
    await new Promise(resolve => setImmediate(resolve))
    await service.terminate()
    recognitionResult.resolve(result('Late result'))

    await assert.rejects(recognition, new RegExp(OCR_CANCELLED_MESSAGE))
    assert.equal(terminations, 1)
})

test('twenty complete and terminate cycles leave no ready worker', async () => {
    let creations = 0
    let terminations = 0
    const service = new OCRService(async () => {
        creations++
        return {
            recognize: async () => result(),
            terminate: async () => { terminations++ },
        }
    })

    for (let index = 0; index < 20; index++) {
        await service.recognize(`image-${index}`, undefined, 'eng')
        await service.terminate()
        assert.equal(service.isReady(), false)
    }
    assert.equal(creations, 20)
    assert.equal(terminations, 20)
})
