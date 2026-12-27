export type CatalogRoot = 'library' | 'tools' | 'desk'

export type CatalogEntry = {
  name: string
  kind: 'folder' | 'repository' | 'file'
  size?: number
  digest?: string
}

export type CatalogView = {
  path?: string
  entries: CatalogEntry[]
  text?: string
  more?: boolean
  error?: string
}
