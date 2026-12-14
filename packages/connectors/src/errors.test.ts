import { describe, expect, it } from 'vitest'
import { ConflictError, StorageError, toConnectorError } from './errors'

describe('toConnectorError', () => {
  it('houdt alleen de naam van een browserfout, nooit de boodschap', () => {
    const e = toConnectorError(new DOMException('vol: Geheime naam', 'QuotaExceededError'))
    expect(e).toBeInstanceOf(StorageError)
    expect(e.name).toBe('QuotaExceededError')
    expect(e.message).not.toContain('Geheime')
  })
  it('een vreemde naam (mogelijk inhoud) wordt Error', () => {
    expect(toConnectorError({ name: 'Geheime naam van een kind' }).name).toBe('Error')
    expect(toConnectorError(null).name).toBe('Error')
    expect(toConnectorError('tekst').name).toBe('Error')
  })
  it('een ConnectorError blijft wat ze is', () => {
    const c = new ConflictError()
    expect(toConnectorError(c)).toBe(c)
  })
})
