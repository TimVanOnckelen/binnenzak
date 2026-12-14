/*
 * Het deel van de File System Access API dat de bestandsconnector gebruikt. lib.dom kent de
 * kiezers en de permissies (nog) niet. Waarom geen @types-pakket: dit zijn een paar regels, en
 * het houdt de connector testbaar met een nep-venster.
 */

export type FsaPermissionState = 'granted' | 'denied' | 'prompt'

export interface FsaWritable {
  write(data: Blob): Promise<void>
  close(): Promise<void>
}

export interface FsaFileHandle {
  readonly kind: 'file'
  readonly name: string
  getFile(): Promise<File>
  createWritable?(): Promise<FsaWritable>
  queryPermission?(d: { mode: 'read' | 'readwrite' }): Promise<FsaPermissionState>
  requestPermission?(d: { mode: 'read' | 'readwrite' }): Promise<FsaPermissionState>
}

export interface FsaFileType {
  description?: string
  accept: Record<string, string[]>
}

export interface FsaOpenOptions {
  types?: FsaFileType[]
  excludeAcceptAllOption?: boolean
  multiple?: boolean
}

export interface FsaSaveOptions {
  suggestedName?: string
  types?: FsaFileType[]
  excludeAcceptAllOption?: boolean
}
