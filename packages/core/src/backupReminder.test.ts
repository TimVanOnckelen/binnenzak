import { describe, expect, it } from 'vitest'
import { BACKUP_INTERVAL_DAYS, BACKUP_INTERVAL_MS, isReminderDue, markChange, markExported, readBackupSince } from './backupReminder'
import type { StorageLike } from './storage'

const KEY = 'test_backup_since'
const memory = (): StorageLike & { data: Map<string, string> } => {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  }
}

describe('isReminderDue', () => {
  it('kent een termijn van 7 dagen', () => {
    expect(BACKUP_INTERVAL_DAYS).toBe(7)
    expect(isReminderDue(1000, 1000 + BACKUP_INTERVAL_MS - 1, 'local')).toBe(false)
    expect(isReminderDue(1000, 1000 + BACKUP_INTERVAL_MS, 'local')).toBe(true)
  })
  it('toont niets zonder wijzigingen of bij cloudopslag', () => {
    expect(isReminderDue(null, 10 * BACKUP_INTERVAL_MS, 'local')).toBe(false)
    expect(isReminderDue(0, 10 * BACKUP_INTERVAL_MS, 'cloud')).toBe(false)
  })
  it('toont niets bij een tijdstip in de toekomst (klok teruggezet)', () => {
    expect(isReminderDue(5000, 1000, 'local')).toBe(false)
    expect(isReminderDue(5000 + BACKUP_INTERVAL_MS, 5000, 'local')).toBe(false)
  })
})

describe('opslag van het tijdstip', () => {
  it('bewaart alleen het eerste tijdstip en wist het na een back-up', () => {
    const s = memory()
    markChange(s, KEY, 100)
    markChange(s, KEY, 900)
    expect(readBackupSince(s, KEY)).toBe(100)
    markExported(s, KEY)
    expect(readBackupSince(s, KEY)).toBeNull()
    markChange(s, KEY, 900)
    expect(readBackupSince(s, KEY)).toBe(900)
  })
  it('bewaart enkel een getal onder de sleutel van de app, geen inhoud', () => {
    const s = memory()
    markChange(s, KEY, 123456.9)
    expect([...s.data.entries()]).toEqual([[KEY, '123456']])
  })
  it('negeert een kapotte waarde en een opslag die gooit', () => {
    const s = memory()
    for (const raw of ['abc', '-5', '1.5', '', '1234567890123456']) {
      s.setItem(KEY, raw)
      expect(readBackupSince(s, KEY)).toBeNull()
    }
    const kapot: StorageLike = {
      getItem: () => { throw new Error('x') },
      setItem: () => { throw new Error('x') },
      removeItem: () => { throw new Error('x') },
    }
    expect(readBackupSince(kapot, KEY)).toBeNull()
    expect(() => markChange(kapot, KEY, 1)).not.toThrow()
    expect(() => markExported(kapot, KEY)).not.toThrow()
  })
})
