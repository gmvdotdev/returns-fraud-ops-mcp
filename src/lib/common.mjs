import { readFileSync } from 'node:fs';

export const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

export class DomainError extends Error {
  constructor(message, code = 'INVALID_INPUT') {
    super(message);
    this.code = code;
  }
}

export function result(structuredContent) {
  return {
    content: [{ type: 'text', text: JSON.stringify(structuredContent) }],
    structuredContent,
  };
}

export function failure(error) {
  const { message, code } = error instanceof DomainError
    ? error : new DomainError('Calculation failed.', 'INTERNAL_ERROR');
  return { ...result({ error: { code, message } }), isError: true };
}

export function execute(tool, args) {
  try {
    const parsed = tool.schema.safeParse(args);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const field = issue.path.join('.') || 'arguments';
      throw new DomainError(`${field} — ${issue.message}`);
    }
    return result(tool.run(parsed.data));
  } catch (error) {
    return failure(error);
  }
}
