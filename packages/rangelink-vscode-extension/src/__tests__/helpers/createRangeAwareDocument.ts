import { createMockDocument } from './createMockDocument';

import * as vscode from 'vscode';

/**
 * Create a TextDocument double whose `getText(range?)` honors line and
 * character positions against a real content string, so a selection spanning
 * several lines includes the line terminators exactly as VS Code reports them.
 *
 * @param content - The full document text, with LF or CRLF line endings
 * @param overrides - Document properties to set on the double (uri, etc.)
 * @returns Mock TextDocument with a range-aware `getText`
 */
export const createRangeAwareDocument = (content: string, overrides: Partial<vscode.TextDocument> = {}): vscode.TextDocument => {
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const lines = content.split(eol);
  const lineStarts: number[] = [];
  let offset = 0;
  for (const line of lines) {
    lineStarts.push(offset);
    offset += line.length + eol.length;
  }
  const offsetAt = (position: vscode.Position): number => lineStarts[position.line] + position.character;

  return createMockDocument({
    ...overrides,
    getText: jest.fn((range?: vscode.Range): string => {
      if (!range) {
        return content;
      }
      const start = offsetAt(range.start);
      const end = offsetAt(range.end);
      return content.slice(Math.min(start, end), Math.max(start, end));
    }),
  });
};
