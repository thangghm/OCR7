/**
 * LanguagePicker Component
 *
 * Pick up to three OCR languages. The list shows full names; the closed box shows the chosen
 * languages in order as short tags ("Vi-En-Kr"). The first one is the primary language.
 */

import { useEffect, useId, useRef, useState } from 'react'
import { MAX_OCR_LANGUAGES, OCR_LANGUAGES, formatOcrLanguageTag } from '../../shared/ocrLanguages'
import './LanguagePicker.css'

interface LanguagePickerProps {
    languages: string[]
    onChange?: (languages: string[]) => void
    disabled?: boolean
    /** Replaces the tag while the language is not user-selectable (for example "Auto (API)"). */
    disabledLabel?: string
    disabledTitle?: string
}

export function LanguagePicker({
    languages,
    onChange,
    disabled = false,
    disabledLabel,
    disabledTitle,
}: LanguagePickerProps) {
    const [open, setOpen] = useState(false)
    const [activeIndex, setActiveIndex] = useState(0)
    const rootRef = useRef<HTMLDivElement>(null)
    const triggerRef = useRef<HTMLButtonElement>(null)
    const listRef = useRef<HTMLUListElement>(null)
    const listId = useId()
    const atLimit = languages.length >= MAX_OCR_LANGUAGES

    // Close when the pointer goes down anywhere else, or when the control becomes unavailable.
    useEffect(() => {
        if (!open) return
        const onPointerDown = (event: MouseEvent) => {
            if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
        }
        document.addEventListener('mousedown', onPointerDown)
        return () => document.removeEventListener('mousedown', onPointerDown)
    }, [open])

    useEffect(() => {
        if (disabled) setOpen(false)
    }, [disabled])

    useEffect(() => {
        if (open) listRef.current?.focus()
    }, [open])

    const isSelectable = (code: string) => {
        const selected = languages.includes(code)
        if (selected) return languages.length > 1 // the last language cannot be removed
        return !atLimit
    }

    const toggle = (code: string) => {
        if (!isSelectable(code)) return
        const next = languages.includes(code) ? languages.filter(item => item !== code) : [...languages, code]
        onChange?.(next)
    }

    const openList = () => {
        const firstSelected = OCR_LANGUAGES.findIndex(language => languages.includes(language.code))
        setActiveIndex(Math.max(0, firstSelected))
        setOpen(true)
    }

    const closeList = () => {
        setOpen(false)
        triggerRef.current?.focus()
    }

    const onTriggerKeyDown = (event: React.KeyboardEvent) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            openList()
        }
    }

    const onListKeyDown = (event: React.KeyboardEvent) => {
        if (event.key === 'ArrowDown') {
            event.preventDefault()
            setActiveIndex(index => Math.min(OCR_LANGUAGES.length - 1, index + 1))
        } else if (event.key === 'ArrowUp') {
            event.preventDefault()
            setActiveIndex(index => Math.max(0, index - 1))
        } else if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault()
            setActiveIndex(event.key === 'Home' ? 0 : OCR_LANGUAGES.length - 1)
        } else if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            toggle(OCR_LANGUAGES[activeIndex].code)
        } else if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            closeList()
        } else if (event.key === 'Tab') {
            setOpen(false)
        }
    }

    const tag = disabled && disabledLabel ? disabledLabel : formatOcrLanguageTag(languages)
    const fullNames = languages.map(code => OCR_LANGUAGES.find(language => language.code === code)?.label ?? code).join(', ')

    return (
        <div className="language-picker" ref={rootRef}>
            <button
                ref={triggerRef}
                type="button"
                className="language-picker-trigger"
                role="combobox"
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-controls={listId}
                aria-label={`OCR languages: ${fullNames}`}
                title={disabled ? disabledTitle : `OCR languages: ${fullNames}`}
                disabled={disabled}
                onClick={() => (open ? closeList() : openList())}
                onKeyDown={onTriggerKeyDown}
            >
                {tag}
            </button>
            {open && (
                <ul
                    id={listId}
                    ref={listRef}
                    className="language-picker-list"
                    role="listbox"
                    aria-multiselectable="true"
                    aria-label="OCR languages"
                    aria-activedescendant={`${listId}-${OCR_LANGUAGES[activeIndex].code}`}
                    tabIndex={-1}
                    onKeyDown={onListKeyDown}
                >
                    {OCR_LANGUAGES.map((language, index) => {
                        const selected = languages.includes(language.code)
                        const selectable = isSelectable(language.code)
                        const order = languages.indexOf(language.code) + 1
                        return (
                            <li
                                key={language.code}
                                id={`${listId}-${language.code}`}
                                role="option"
                                aria-selected={selected}
                                aria-disabled={!selectable}
                                className={[
                                    'language-picker-option',
                                    selected ? 'selected' : '',
                                    index === activeIndex ? 'active' : '',
                                    selectable ? '' : 'unavailable',
                                ].join(' ').trim()}
                                onMouseEnter={() => setActiveIndex(index)}
                                onClick={() => toggle(language.code)}
                            >
                                <span className="language-picker-check" aria-hidden="true">{selected ? order : ''}</span>
                                <span>{language.label}</span>
                            </li>
                        )
                    })}
                    <li className="language-picker-hint" aria-hidden="true">
                        Up to {MAX_OCR_LANGUAGES} languages. The first one is the primary language.
                    </li>
                </ul>
            )}
        </div>
    )
}
