import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_HISTORY_LIMIT, MAX_HISTORY_LIMIT, MAX_HISTORY_TEXT_LENGTH, addHistoryEntry, isHistoryId, isHistoryLimit, normalizeHistory } from '../shared/history.ts'

/** Keeps history in memory the way the app's platform bridge keeps it in its store. */
function repository(initial = [], limit = () => DEFAULT_HISTORY_LIMIT) {
    let stored = initial
    let clock = 1000
    let sequence = 0
    const list = () => normalizeHistory(stored, limit())
    const repo = {
        list,
        add(text) {
            const current = list()
            const now = clock++
            const next = addHistoryEntry(current, text, `hist_${now}_${++sequence}`, now, limit())
            if (next === current) return false
            stored = next
            return true
        },
        delete(id) {
            stored = list().filter(entry => entry.id !== id)
            return stored
        },
        // A changed limit rewrites the stored history, so entries beyond it are dropped.
        trim() {
            stored = list()
        },
        clear() {
            stored = []
        },
    }
    return { repo, stored: () => stored }
}

test('results are listed newest first and capped at ten by default', () => {
    const { repo } = repository()
    for (let index = 1; index <= 12; index++) repo.add(`result ${index}`)
    const entries = repo.list()
    assert.equal(entries.length, DEFAULT_HISTORY_LIMIT)
    assert.equal(entries[0].text, 'result 12')
    assert.equal(entries.at(-1).text, 'result 3')
})

test('the history follows the configured limit and trimming drops what is beyond it', () => {
    let limit = MAX_HISTORY_LIMIT
    const { repo, stored } = repository([], () => limit)
    for (let index = 1; index <= 55; index++) repo.add(`result ${index}`)
    assert.equal(repo.list().length, MAX_HISTORY_LIMIT)
    limit = 3
    assert.deepEqual(repo.list().map(entry => entry.text), ['result 55', 'result 54', 'result 53'])
    repo.trim()
    assert.equal(stored().length, 3)
    // Raising the limit again does not bring the trimmed results back.
    limit = 20
    assert.equal(repo.list().length, 3)
})

test('history limits are whole numbers from 1 to 50', () => {
    for (const value of [1, 10, 50]) assert.equal(isHistoryLimit(value), true)
    for (const value of [0, 51, 2.5, -1, '10', null, Number.NaN]) assert.equal(isHistoryLimit(value), false)
})

test('blank, oversized and repeated results are not stored', () => {
    const { repo } = repository()
    assert.equal(repo.add('first'), true)
    assert.equal(repo.add('first'), false)
    assert.equal(repo.add('   \n '), false)
    assert.equal(repo.add('x'.repeat(MAX_HISTORY_TEXT_LENGTH + 1)), false)
    assert.equal(repo.add('x'.repeat(MAX_HISTORY_TEXT_LENGTH)), true)
    // The same text is fine again once something else came in between.
    assert.equal(repo.add('first'), true)
    assert.equal(repo.list().length, 3)
})

test('an entry can be deleted and the whole history cleared', () => {
    const { repo } = repository()
    repo.add('a')
    repo.add('b')
    const [newest] = repo.list()
    assert.deepEqual(repo.delete(newest.id).map(entry => entry.text), ['a'])
    assert.deepEqual(repo.delete('hist_unknown').map(entry => entry.text), ['a'])
    repo.clear()
    assert.deepEqual(repo.list(), [])
})

test('damaged stored data is reduced to the valid entries', () => {
    const valid = { id: 'hist_1_1', text: 'kept', createdAt: 5 }
    const entries = normalizeHistory([
        valid,
        valid,
        { id: 'bad id', text: 'x', createdAt: 1 },
        { id: 'hist_2_2', text: '', createdAt: 1 },
        { id: 'hist_3_3', text: 'y', createdAt: 'now' },
        null,
        'text',
    ])
    assert.deepEqual(entries, [valid])
    assert.deepEqual(normalizeHistory('not a list'), [])
    assert.deepEqual(normalizeHistory(undefined), [])
})

test('history ids are recognized strictly', () => {
    assert.equal(isHistoryId('hist_17_3'), true)
    for (const value of ['', 'model_1', 'hist_', 'hist_a b', 42, null]) assert.equal(isHistoryId(value), false)
    assert.deepEqual(addHistoryEntry([], 'text', 'hist_1_1', 5), [{ id: 'hist_1_1', text: 'text', createdAt: 5 }])
})
