/**
 * Integration tests for text fragment link generation.
 *
 * These tests verify the full flow from a VSCode selection to the emitted link
 * WITHOUT mocking matchTextFragmentInDocument, normalizeEOL, or formatTextFragment. They
 * use a range-aware document double that maps line/character positions to
 * offsets in a real CRLF document, so the selected text is extracted exactly as
 * VS Code would return it.
 *
 * Purpose: Ensure the unit-test mocks accurately represent real
 * text-fragment-ts behavior, in particular that CRLF documents emit `%0A`
 * (never `%0D`) inside the text directive and that generated links resolve back
 * to the selected text through parseTextFragment.
 */
import { generateTextFragmentLink, type GenerateTextFragmentLinkOptions } from '../../utils/generateTextFragmentLink';
import { createMockPosition, createMockSelection, createRangeAwareDocument } from '../helpers';

import { createMockLogger } from '@couimet/logger-contract-testing';
import { type ParsedTextFragment, parseTextFragment } from 'text-fragment-ts';
import * as vscode from 'vscode';

let mockLogger: ReturnType<typeof createMockLogger>;

const mockSelection = (startLine: number, startCharacter: number, endLine: number, endCharacter: number): vscode.Selection => {
  const start = createMockPosition({ line: startLine, character: startCharacter });
  const end = createMockPosition({ line: endLine, character: endCharacter });
  return createMockSelection({
    anchor: start,
    active: end,
    start,
    end,
    isReversed: false,
    isEmpty: false,
  });
};

const generateFromSelection = (content: string, selection: vscode.Selection, referencePath = 'src/file.ts'): ReturnType<typeof generateTextFragmentLink> => {
  const options: GenerateTextFragmentLinkOptions = {
    referencePath,
    document: createRangeAwareDocument(content),
    selections: [selection],
    logger: mockLogger,
  };
  return generateTextFragmentLink(options);
};

describe('text fragment generation integration', () => {
  beforeEach(() => {
    mockLogger = createMockLogger();
  });

  it('extracts a single-line selection from a CRLF document and percent-encodes reserved characters', () => {
    const selection = mockSelection(1, 6, 1, 18); // 'answer = 42;'

    const result = generateFromSelection('alpha\r\nconst answer = 42;\r\nomega', selection);

    const expectedLink = 'src/file.ts:~:text=answer%20%3D%2042%3B';
    expect(result).toBeSuccessWith((link: string) => {
      expect(link).toBe(expectedLink);
    });
    expect(mockLogger.info).toHaveBeenCalledWith({ fn: 'generateTextFragmentLink', link: expectedLink }, `Generated text fragment link: ${expectedLink}`);

    const parsed = parseTextFragment(expectedLink);
    expect(parsed).toBeSuccessWith((parsedLink: ParsedTextFragment) => {
      expect({ path: parsedLink.path, directive: parsedLink.directive }).toStrictEqual({
        path: 'src/file.ts',
        directive: { start: 'answer = 42;' },
      });
    });
  });

  it('emits %0A (never %0D) for a selection spanning a CRLF line break', () => {
    const selection = mockSelection(1, 0, 2, 6); // 'first\r\nsecond'

    const result = generateFromSelection('head\r\nfirst\r\nsecond\r\ntail', selection);

    const expectedLink = 'src/file.ts:~:text=first%0Asecond';
    expect(result).toBeSuccessWith((link: string) => {
      expect(link).toBe(expectedLink);
      expect(link).not.toContain('%0D');
    });

    const parsed = parseTextFragment(expectedLink);
    expect(parsed).toBeSuccessWith((parsedLink: ParsedTextFragment) => {
      expect({ path: parsedLink.path, directive: parsedLink.directive }).toStrictEqual({
        path: 'src/file.ts',
        directive: { start: 'first\nsecond' },
      });
    });
  });

  it('refuses text that occurs on more than one line of a CRLF document', () => {
    const selection = mockSelection(0, 0, 0, 3); // 'dup'

    const result = generateFromSelection('dup\r\ndup', selection);

    expect(result).toHaveDetailedError('GENERATE_TEXT_FRAGMENT_TEXT_NOT_UNIQUE', {
      message: 'Selected text must be unique to generate a text fragment link',
      functionName: 'generateTextFragmentLink',
      details: { count: 2 },
    });
  });

  it('generates a link when the exact text occurs once and another occurrence differs by case', () => {
    const selection = mockSelection(0, 0, 0, 5); // 'token'

    const result = generateFromSelection('token and Token', selection);

    const expectedLink = 'src/file.ts:~:text=token';
    expect(result).toBeSuccessWith((link: string) => {
      expect(link).toBe(expectedLink);
    });

    const parsed = parseTextFragment(expectedLink);
    expect(parsed).toBeSuccessWith((parsedLink: ParsedTextFragment) => {
      expect({ path: parsedLink.path, directive: parsedLink.directive }).toStrictEqual({
        path: 'src/file.ts',
        directive: { start: 'token' },
      });
    });
  });

  it('refuses a selection that starts inside a word, because navigation cannot resolve it', () => {
    const selection = mockSelection(0, 7, 0, 11); // 'alue'

    const result = generateFromSelection('const value = 42;', selection);

    expect(result).toHaveDetailedError('GENERATE_TEXT_FRAGMENT_TEXT_NOT_FOUND', {
      message: 'Selected text does not start and end on word boundaries',
      functionName: 'generateTextFragmentLink',
    });
  });

  it('refuses a selection that starts inside a word when the same text occurs elsewhere', () => {
    const selection = mockSelection(0, 1, 0, 5); // 'alue' inside 'value'

    const result = generateFromSelection('value alue', selection);

    expect(result).toHaveDetailedError('GENERATE_TEXT_FRAGMENT_TEXT_NOT_FOUND', {
      message: 'Selected text does not start and end on word boundaries',
      functionName: 'generateTextFragmentLink',
    });
  });

  it('refuses a mid-word selection when two word-bounded copies of the same text exist', () => {
    const selection = mockSelection(0, 1, 0, 5); // 'alue' inside the first 'value'

    const result = generateFromSelection('value alue alue', selection);

    expect(result).toHaveDetailedError('GENERATE_TEXT_FRAGMENT_TEXT_NOT_FOUND', {
      message: 'Selected text does not start and end on word boundaries',
      functionName: 'generateTextFragmentLink',
    });
  });

  it('refuses a selection that ends inside a run of whitespace and names the whitespace cause', () => {
    const selection = mockSelection(0, 0, 0, 4); // 'foo ' with one of the two trailing spaces

    const result = generateFromSelection('foo  ', selection);

    expect(result).toHaveDetailedError('GENERATE_TEXT_FRAGMENT_SELECTION_IN_WHITESPACE_RUN', {
      message: 'Selected text starts or ends inside a run of whitespace',
      functionName: 'generateTextFragmentLink',
    });
  });

  it('generates a link when the selection stops before the run of whitespace', () => {
    const selection = mockSelection(0, 0, 0, 3); // 'foo', with the whole run of trailing spaces left out

    const result = generateFromSelection('foo  ', selection);

    const expectedLink = 'src/file.ts:~:text=foo';
    expect(result).toBeSuccessWith((link: string) => {
      expect(link).toBe(expectedLink);
    });
  });

  it('generates a link for the standalone occurrence of a word that also appears inside another word', () => {
    const selection = mockSelection(0, 6, 0, 10); // 'alue' after the space

    const result = generateFromSelection('value alue', selection);

    const expectedLink = 'src/file.ts:~:text=alue';
    expect(result).toBeSuccessWith((link: string) => {
      expect(link).toBe(expectedLink);
    });

    const parsed = parseTextFragment(expectedLink);
    expect(parsed).toBeSuccessWith((parsedLink: ParsedTextFragment) => {
      expect({ path: parsedLink.path, directive: parsedLink.directive }).toStrictEqual({
        path: 'src/file.ts',
        directive: { start: 'alue' },
      });
    });
  });

  it('refuses a mid-word selection on a line after a CRLF line break', () => {
    const selection = mockSelection(1, 1, 1, 5); // 'alue' inside 'value' on the second line

    const result = generateFromSelection('alpha\r\nvalue alue', selection);

    expect(result).toHaveDetailedError('GENERATE_TEXT_FRAGMENT_TEXT_NOT_FOUND', {
      message: 'Selected text does not start and end on word boundaries',
      functionName: 'generateTextFragmentLink',
    });
  });

  it('generates a link for a selection on a line after a CRLF line break', () => {
    const selection = mockSelection(1, 0, 1, 4); // 'beta'

    const result = generateFromSelection('alpha\r\nbeta\r\nomega', selection);

    const expectedLink = 'src/file.ts:~:text=beta';
    expect(result).toBeSuccessWith((link: string) => {
      expect(link).toBe(expectedLink);
    });
  });
});
