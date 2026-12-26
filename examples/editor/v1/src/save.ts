type Version = { version: number, text: string }

export function beginDraft(original: Version) {
  return { original: { ...original }, text: original.text }
}

export function showConflict(current: Version, draft: string) {
  return {
    message: '另一窗口已先保存，请对比两稿',
    latest: current.text,
    local: draft
  }
}
