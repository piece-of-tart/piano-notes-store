import { createContext, useContext } from 'react'
import { post } from '../shared'

export const EditorAccount = createContext<string | null>(null)

// A tab can retain an unsaved draft while another tab switches accounts.
// The API checks the expected user against the authenticated session.
export function useEditorialPost() {
  const account = useContext(EditorAccount)
  if (!account) throw new Error('Editor session missing')
  return <T>(path: string, body?: unknown) => post<T>(path, body, account)
}
