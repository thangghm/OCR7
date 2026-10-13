const { app, desktopCapturer, screen } = require('electron')
const os = require('node:os')
const { performance } = require('node:perf_hooks')

const iterationsArgument = process.argv.find(argument => argument.startsWith('--iterations='))
const iterations = iterationsArgument ? Number(iterationsArgument.split('=')[1]) : 10
if (!Number.isInteger(iterations) || iterations < 1) throw new Error('iterations must be a positive integer')
const modeArgument = process.argv.find(argument => argument.startsWith('--mode='))
const mode = modeArgument ? modeArgument.split('=')[1] : 'current'
if (!['legacy', 'current'].includes(mode)) throw new Error('mode must be legacy or current')

function percentile(values, ratio) {
    const sorted = [...values].sort((left, right) => left - right)
    return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * ratio) - 1)]
}

async function captureDisplay(display) {
    const requestedSize = {
        width: Math.max(1, Math.round(display.bounds.width * (mode === 'current' ? display.scaleFactor : 1))),
        height: Math.max(1, Math.round(display.bounds.height * (mode === 'current' ? display.scaleFactor : 1))),
    }
    const startedAt = performance.now()
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: requestedSize })
    const displayIndex = screen.getAllDisplays().findIndex(candidate => candidate.id === display.id)
    const source = mode === 'current'
        ? sources.find(candidate => candidate.display_id === String(display.id))
        : sources.find(candidate => candidate.display_id === String(display.id)) ?? sources[displayIndex] ?? sources[0]
    if (!source) throw new Error(`No source matched display ${display.id}`)
    const thumbnailSize = source.thumbnail.getSize()
    if (source.thumbnail.isEmpty() || thumbnailSize.width <= 0 || thumbnailSize.height <= 0) {
        throw new Error(`Display ${display.id} returned an empty thumbnail`)
    }
    const crop = {
        x: Math.floor(thumbnailSize.width / 4),
        y: Math.floor(thumbnailSize.height / 4),
        width: Math.max(1, Math.floor(thumbnailSize.width / 2)),
        height: Math.max(1, Math.floor(thumbnailSize.height / 2)),
    }
    const cropped = source.thumbnail.crop(crop)
    if (cropped.isEmpty()) throw new Error(`Display ${display.id} returned an empty crop`)
    return {
        durationMs: performance.now() - startedAt,
        thumbnailSize,
        cropSize: cropped.getSize(),
    }
}

app.whenReady().then(async () => {
    const displays = screen.getAllDisplays()
    const results = []
    for (const display of displays) {
        await captureDisplay(display)
        const durations = []
        let details
        let peakRss = process.memoryUsage().rss
        for (let index = 0; index < iterations; index++) {
            details = await captureDisplay(display)
            durations.push(details.durationMs)
            peakRss = Math.max(peakRss, process.memoryUsage().rss)
        }
        results.push({
            displayId: String(display.id),
            boundsDip: display.bounds,
            scaleFactor: display.scaleFactor,
            thumbnailPx: details.thumbnailSize,
            cropPx: details.cropSize,
            medianMs: Math.round(percentile(durations, 0.5)),
            p95Ms: Math.round(percentile(durations, 0.95)),
            peakRssMiB: Math.round(peakRss / 1024 / 1024),
        })
    }
    const output = {
        generatedAt: new Date().toISOString(),
        environment: {
            platform: `${process.platform} ${os.release()}`,
            electron: process.versions.electron,
            cpu: os.cpus()[0]?.model ?? 'unknown',
            logicalCores: os.cpus().length,
            ramGiB: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
        },
        iterations,
        mode,
        displayCount: displays.length,
        displays: results,
    }
    process.stdout.write(`${JSON.stringify(output, null, 2)}\n`)
    app.quit()
}).catch(error => {
    console.error(error instanceof Error ? error.message : 'Capture benchmark failed')
    app.exit(1)
})
