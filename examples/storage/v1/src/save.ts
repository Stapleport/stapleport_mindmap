type Version = { version: number, text: string }

export function saveDraft(current: Version, base: number, text: string) {
  if (base !== current.version) {
    return { status: 'conflict', current }
  }

  const next = { version: current.version + 1, text }
  return { status: 'saved', current: next }
}
