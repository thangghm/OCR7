import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { performance } from 'node:perf_hooks'
import { pathToFileURL } from 'node:url'
import Tesseract from 'tesseract.js'

const iterationsArg = process.argv.find(argument => argument.startsWith('--iterations='))
const iterations = iterationsArg ? Number(iterationsArg.split('=')[1]) : 10
if (!Number.isInteger(iterations) || iterations < 1) throw new Error('iterations must be a positive integer')

const root = path.resolve(import.meta.dirname, '..')
const serviceModuleArg = process.argv.find(argument => argument.startsWith('--service-module='))
const serviceModule = serviceModuleArg
    ? path.resolve(root, serviceModuleArg.split('=')[1])
    : path.join(root, 'src', 'services', 'OCRService.ts')
const { OCRService } = await import(pathToFileURL(serviceModule).href)
const fixtureDirectory = path.join(root, 'tests', 'fixtures', 'performance')
const cacheDirectory = path.join(root, '.cache', 'ocr-benchmark')
await fs.mkdir(cacheDirectory, { recursive: true })

const fixtures = [
    { file: 'small-en.png', language: 'eng', format: 'PNG', size: 'small', expected: 'OCR7 QUICK BROWN FOX 1234567890' },
    {
        file: 'large-en.png', language: 'eng', format: 'PNG', size: 'large', expected: [
            'OCR7 PERFORMANCE FIXTURE ENGLISH',
            'The quick brown fox jumps over the lazy dog',
            'Pack my box with five dozen liquor jugs',
            'Screen capture must preserve every pixel',
            'Warm runs reuse exactly one OCR worker',
            'Cold runs include worker initialization',
            'Numbers 0123456789 9876543210',
            'Symbols comma period colon slash',
            'This image contains synthetic text only',
            'No credentials or user data are included',
        ].join(' '),
    },
    { file: 'small-vi.jpg', language: 'vie', format: 'JPEG', size: 'small', expected: 'OCR7 TIẾNG VIỆT CÓ DẤU 1234567890' },
    {
        file: 'large-vi.jpg', language: 'vie', format: 'JPEG', size: 'large', expected: [
            'OCR7 DỮ LIỆU ĐO HIỆU NĂNG TIẾNG VIỆT',
            'Chú cáo nâu nhanh nhẹn nhảy qua hàng rào',
            'Ảnh chụp màn hình phải giữ đúng từng điểm ảnh',
            'Lần chạy nóng sử dụng lại đúng một OCR worker',
            'Lần chạy lạnh bao gồm thời gian khởi tạo',
            'Số kiểm tra 0123456789 9876543210',
            'Dấu tiếng Việt ă â đ ê ô ơ ư á à ả ã ạ',
            'Đây chỉ là dữ liệu tổng hợp để kiểm thử',
            'Không chứa thông tin hoặc bí mật người dùng',
        ].join(' '),
    },
]

function percentile(values, ratio) {
    const sorted = [...values].sort((left, right) => left - right)
    return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * ratio) - 1)]
}

function normalize(value) {
    return value.normalize('NFC').toLocaleUpperCase('vi-VN').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

function levenshtein(left, right) {
    const previous = Array.from({ length: right.length + 1 }, (_, index) => index)
    for (let leftIndex = 1; leftIndex <= left.length; leftIndex++) {
        let diagonal = previous[0]
        previous[0] = leftIndex
        for (let rightIndex = 1; rightIndex <= right.length; rightIndex++) {
            const above = previous[rightIndex]
            previous[rightIndex] = Math.min(
                previous[rightIndex] + 1,
                previous[rightIndex - 1] + 1,
                diagonal + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1),
            )
            diagonal = above
        }
    }
    return previous[right.length]
}

function similarity(actual, expected) {
    const normalizedActual = normalize(actual)
    const normalizedExpected = normalize(expected)
    const length = Math.max(normalizedActual.length, normalizedExpected.length, 1)
    return Math.max(0, 1 - levenshtein(normalizedActual, normalizedExpected) / length)
}

async function measure(operation) {
    let peakRss = process.memoryUsage().rss
    const sampler = setInterval(() => {
        peakRss = Math.max(peakRss, process.memoryUsage().rss)
    }, 20)
    const startedAt = performance.now()
    try {
        const value = await operation()
        return { value, durationMs: performance.now() - startedAt, peakRss }
    } finally {
        clearInterval(sampler)
    }
}

function createMeasuredService(workerStats) {
    return new OCRService(async (language, onProgress = () => {}) => {
        workerStats.created++
        workerStats.alive++
        workerStats.peakAlive = Math.max(workerStats.peakAlive, workerStats.alive)
        const worker = await Tesseract.createWorker(language, 1, {
            cachePath: cacheDirectory,
            logger: message => onProgress({ status: message.status, progress: message.progress }),
        })
        return {
            recognize: worker.recognize.bind(worker),
            terminate: async () => {
                try {
                    return await worker.terminate()
                } finally {
                    workerStats.alive--
                }
            },
        }
    })
}

const cases = []
for (const fixture of fixtures) {
    const fixturePath = path.join(fixtureDirectory, fixture.file)
    await fs.access(fixturePath)
    const workerStats = { created: 0, alive: 0, peakAlive: 0 }

    const coldService = createMeasuredService(workerStats)
    const cold = await measure(() => coldService.recognize(fixturePath, undefined, fixture.language))
    await coldService.terminate()

    const warmService = createMeasuredService(workerStats)
    await warmService.recognize(fixturePath, undefined, fixture.language)
    const warmDurations = []
    const confidences = []
    const similarities = []
    let warmPeakRss = process.memoryUsage().rss
    for (let index = 0; index < iterations; index++) {
        const warm = await measure(() => warmService.recognize(fixturePath, undefined, fixture.language))
        warmDurations.push(warm.durationMs)
        warmPeakRss = Math.max(warmPeakRss, warm.peakRss)
        confidences.push(warm.value.confidence)
        similarities.push(similarity(warm.value.text, fixture.expected))
    }
    await warmService.terminate()

    cases.push({
        ...fixture,
        coldMs: Math.round(cold.durationMs),
        warmMedianMs: Math.round(percentile(warmDurations, 0.5)),
        warmP95Ms: Math.round(percentile(warmDurations, 0.95)),
        peakRssMiB: Math.round(Math.max(cold.peakRss, warmPeakRss) / 1024 / 1024),
        confidenceMedian: Number(percentile(confidences, 0.5).toFixed(1)),
        similarityMedian: Number(percentile(similarities, 0.5).toFixed(3)),
        workerCreations: workerStats.created,
        peakWorkers: workerStats.peakAlive,
    })
}

const output = {
    generatedAt: new Date().toISOString(),
    environment: {
        platform: `${process.platform} ${os.release()}`,
        node: process.version,
        cpu: os.cpus()[0]?.model ?? 'unknown',
        logicalCores: os.cpus().length,
        ramGiB: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
    },
    iterations,
    serviceModule: path.relative(root, serviceModule),
    cacheDirectory: path.relative(root, cacheDirectory),
    cases,
}

process.stdout.write(`${JSON.stringify(output, null, 2)}\n`)
