import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
    OCRService,
    OCR_ASSET_LOAD_FAILED_MESSAGE,
    OCR_CANCELLED_MESSAGE,
    mapWorkerProgress,
    resolveOcrLanguage,
} from '../src/services/OCRService.ts'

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

test('forwards real worker progress monotonically to the active OCR job', async () => {
    const events = []
    let reportWorkerProgress
    const worker = {
        recognize: async () => {
            reportWorkerProgress({ status: 'recognizing text', progress: 0.4 })
            reportWorkerProgress({ status: 'recognizing text', progress: 0.2 })
            return result()
        },
        terminate: async () => {},
    }
    const service = new OCRService(async (_language, onProgress) => {
        reportWorkerProgress = onProgress
        onProgress({ status: 'loading language traineddata', progress: 0.5 })
        return worker
    })

    await service.recognize('image', event => events.push(event), 'eng')

    assert.deepEqual(events, [
        { status: 'Preparing OCR...', progress: 0 },
        { status: 'Loading language traineddata', progress: 23 },
        { status: 'Recognizing text', progress: 65 },
        { status: 'Recognizing text', progress: 65 },
        { status: 'Extracting text...', progress: 98 },
        { status: 'Complete', progress: 100 },
    ])
})

test('maps worker progress into bounded phase ranges', () => {
    assert.deepEqual(mapWorkerProgress({ status: 'loading tesseract core', progress: 0.5 }), {
        status: 'Loading tesseract core', progress: 5,
    })
    assert.deepEqual(mapWorkerProgress({ status: 'recognizing text', progress: 2 }), {
        status: 'Recognizing text', progress: 95,
    })
})

test('reports when OCR worker or language downloads cannot be loaded', async () => {
    const service = new OCRService(async () => {
        throw new Error('synthetic network failure')
    })

    await assert.rejects(
        service.recognize('image', undefined, 'eng'),
        { message: OCR_ASSET_LOAD_FAILED_MESSAGE },
    )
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

test('several languages become one Tesseract language string, primary first', () => {
    assert.equal(resolveOcrLanguage('vie+eng+kor'), 'vie+eng+kor')
    assert.equal(resolveOcrLanguage('eng'), 'eng')
    assert.equal(resolveOcrLanguage('chi+jpn'), 'chi_sim+jpn')
    assert.equal(resolveOcrLanguage('eng+eng+vie'), 'eng+vie')
    // Unknown names are dropped; with nothing left English is used.
    assert.equal(resolveOcrLanguage('xx+vie'), 'vie')
    assert.equal(resolveOcrLanguage('xx'), 'eng')
    assert.equal(resolveOcrLanguage(''), 'eng')
})

test('a worker is created for the combined languages and reused until they change', async () => {
    const created = []
    const worker = { recognize: async () => result(), terminate: async () => {} }
    const service = new OCRService(async language => { created.push(language); return worker })
    await service.recognize('image-a', undefined, 'vie+eng')
    await service.recognize('image-b', undefined, 'vie+eng')
    await service.recognize('image-c', undefined, 'vie+eng+kor')
    assert.deepEqual(created, ['vie+eng', 'vie+eng+kor'])
})
