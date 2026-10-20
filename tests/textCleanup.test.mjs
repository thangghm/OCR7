import assert from 'node:assert/strict'
import test from 'node:test'
import { cleanupText } from '../shared/textCleanup.ts'

test('hard-wrapped lines of one paragraph are joined and paragraphs stay separate', () => {
    const wrapped = 'The quick brown fox jumps\nover the lazy dog while\nthe sun sets.\n\nA second paragraph\nstarts here.'
    assert.equal(
        cleanupText(wrapped),
        'The quick brown fox jumps over the lazy dog while the sun sets.\n\nA second paragraph starts here.',
    )
})

test('a word split by a hyphen at a line end is repaired, a real hyphen is kept', () => {
    assert.equal(cleanupText('an inter-\nnational agreement'), 'an international agreement')
    assert.equal(cleanupText('a well-known fact'), 'a well-known fact')
    assert.equal(cleanupText('range 10-\n20 items'), 'range 10- 20 items')
})

test('lists, headings and sentence-per-line text keep their line breaks', () => {
    const list = 'Shopping list:\n- apples\n- pears\n1. first\n2) second'
    assert.equal(cleanupText(list), list)
    assert.equal(cleanupText('First sentence.\nSecond sentence.'), 'First sentence.\nSecond sentence.')
})

test('Vietnamese text keeps its diacritics and joins like other Latin text', () => {
    assert.equal(
        cleanupText('Xin chào các bạn,\nhôm nay trời đẹp.'),
        'Xin chào các bạn, hôm nay trời đẹp.',
    )
})

test('Chinese and Japanese lines are joined without inserting a space', () => {
    assert.equal(cleanupText('今天天气\n很好'), '今天天气很好')
    assert.equal(cleanupText('こんにちは\n世界'), 'こんにちは世界')
})

test('stray spaces, tabs and non-breaking spaces are normalized', () => {
    assert.equal(cleanupText('  too   many\t\tspaces  here  '), 'too many spaces here')
    assert.equal(cleanupText('Hello , world . ( note ) done'), 'Hello, world. (note) done')
    // French keeps the space before "!" and "?".
    assert.equal(cleanupText('Bonjour !'), 'Bonjour !')
})

test('line endings and runs of blank lines collapse to one paragraph break', () => {
    assert.equal(cleanupText('one\r\ntwo\r\n\r\n\r\n\r\nthree'), 'one two\n\nthree')
    assert.equal(cleanupText('\n\n  \n'), '')
    assert.equal(cleanupText(''), '')
})

test('cleaning is idempotent', () => {
    for (const sample of [
        'The quick brown fox jumps\nover the lazy dog while\nthe sun sets.\n\nA second paragraph\nstarts here.',
        'an inter-\nnational agreement\n- a\n- b\nDone.\nNext line',
        '今天天气\n很好\n\nok ( x ) , y',
    ]) {
        const once = cleanupText(sample)
        assert.equal(cleanupText(once), once)
    }
})
