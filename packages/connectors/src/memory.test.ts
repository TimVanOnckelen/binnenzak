import { runConnectorContract, runLocalStoreContract } from './contract'
import { createMemoryConnector, type MemoryData } from './memory'

runConnectorContract('memory', () => ({ connector: createMemoryConnector() }), { largeText: true, idOnCreate: true })

runLocalStoreContract('memory', () => {
  const data: MemoryData = { documents: new Map(), backups: [], meta: new Map() }
  return { store: createMemoryConnector({ data }), second: () => createMemoryConnector({ data }) }
})
