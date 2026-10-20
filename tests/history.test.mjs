import assert from 'node:assert/strict'
import test from 'node:test'
import { HistoryRepository } from '../electron/services/HistoryRepository.ts'
import { MAX_HISTORY_ENTRIES, MAX_HISTORY_TEXT_LENGTH, addHistoryEntry, isHistoryId, normalizeHistory } from '../shared/history.ts'

function repository(initial = []) {
    let stored = initial
    let clock = 1000
    const repo = new HistoryRepository({ read: () => stored, write: entries => { stored = entries } }, () => clock++)
    return { repo, stored: () => stored }
}

test('results are listed newest first and capped at ten', () => {
    const { repo } = repository()
    for (let index = 1; index <= 12; index++) repo.add(`result ${index}`)
    const entries = repo.list()
    assert.equal(entries.length, MAX_HISTORY_ENTRIES)
    assert.equal(entries[0].text, 'result 12')
    assert.equal(entries.at(-1).text, 'result 3')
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
