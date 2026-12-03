// Bridge-owned prompt texts. Callers send an id, never free text, so no
// network caller can decide what gets typed into the user's Kiro chat.

const PROMPTS: Readonly<Record<string, string>> = Object.freeze({
  'criticize': 'criticize this code',
  'refactor': 'refactor this code',
  'test-write': 'write tests for this code',
  'explain': 'explain this file',
  'fix-bug': 'find and fix the bug',
  'optimize': 'optimize this code',
  'review': 'review this code',
  'document': 'document this code',
  'simplify': 'simplify this code',
  'go': 'Go!',
  'git-commit': 'Look at the current git changes, generate a clear commit message, and commit them.',
  'start-spec': 'Turn this into a structured spec. Create requirements first, then a technical design, then break it into tasks. Do not execute anything until I review and approve the plan.',
  'understand-workspace': 'Analyze this workspace. Summarize what this project is, what the key folders and files are, and what context you need before helping me.',
});

const SNIPPETS: Readonly<Record<string, string>> = Object.freeze({
  'be-honest': 'Be honest and critical. Point out what is wrong, suggest better approaches.',
  'dont-code-yet': 'Do not execute yet. Outline the approach first, I will review before any implementation.',
  'show-options': 'Show me 2-3 alternatives with tradeoffs for each.',
  'explain-why': 'Explain your reasoning and tradeoffs before acting.',
  'keep-short': 'Keep it focused. Only what is needed, nothing extra.',
  'no-tests': 'Skip tests for now. Focus on implementation only.',
});

// Prompts that talk about "this code" / "this file" and need the active editor
// file attached as context. The others are not file-scoped: 'git-commit' works
// on the git diff, 'understand-workspace' and 'start-spec' span the whole
// workspace, and 'go' is a bare nudge.
const FILE_SCOPED: ReadonlySet<string> = new Set([
  'criticize',
  'refactor',
  'test-write',
  'explain',
  'fix-bug',
  'optimize',
  'review',
  'document',
  'simplify',
]);

export function getPrompt(id: string): string | null {
  return PROMPTS[id] ?? null;
}

export function isFileScopedPrompt(id: string): boolean {
  return FILE_SCOPED.has(id);
}

export function getSnippet(id: string): string | null {
  return SNIPPETS[id] ?? null;
}
