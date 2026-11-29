const approvalLabels: Record<string, string> = {
  once: 'Allow once',
  session: 'Allow for session',
  always: 'Always allow',
  deny: 'Deny',
}

const approvalKeyNames: Record<string, string> = {
  once: 'o',
  session: 's',
  always: 'a',
  deny: 'd',
}

export function approvalKeys(choices: string[]): Map<string, string> {
  const keys = new Map<string, string>()
  for (const choice of choices) {
    const key = approvalKeyNames[choice.toLowerCase()]
    if (key) keys.set(key, choice)
  }
  return keys
}

export function approvalLabel(choice: string): string {
  return approvalLabels[choice.toLowerCase()] ?? choice
}

export function clarifyAnswer(selected: string[], freeText: string): string {
  return freeText.trim() || selected.join(', ')
}
