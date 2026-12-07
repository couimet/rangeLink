import { generateTextFragmentLink, GenerateTextFragmentLinkOptions } from '../../utils/generateTextFragmentLink';
import { createMockPosition, createMockSelection, createRangeAwareDocument, spyOnFormatTextFragment } from '../helpers';

import type { Logger } from '@couimet/logger-contract';
import { createMockLogger } from '@couimet/logger-contract-testing';
import * as textFragmentPolicy from 'rangelink-text-fragment-ts';
import { TextFragmentError, TextFragmentErrorCodes, TextFragmentResult } from 'text-fragment-ts';
import * as vscode from 'vscode';

const REFERENCE_PATH = 'src/utils/test.ts';

const mockSelection = (startLine: number, startCharacter: number, endLine: number, endCharacter: number, isEmpty = false): vscode.Selection => {
  const start = createMockPosition({ line: startLine, character: startCharacter });
  const end = createMockPosition({ line: endLine, character: endCharacter });
  return createMockSelection({
    anchor: start,
    active: end,
    start,
    end,
    isReversed: false,
    isEmpty,
  });
};

const DOCUMENT_URI = { fsPath: '/project/src/utils/test.ts' } as vscode.Uri;

const createMockDocumentForTest = (fullText: string): vscode.TextDocument => createRangeAwareDocument(fullText, { uri: DOCUMENT_URI });

describe('generateTextFragmentLink', () => {
  let mockLogger: Logger;

  beforeEach(() => {
    mockLogger = createMockLogger();
  });

  describe('input validation', () => {
    it('returns error when selections array is empty', () => {
      const document = createMockDocumentForTest('');

      const options: GenerateTextFragmentLinkOptions = {
        referencePath: REFERENCE_PATH,
        document,
        selections: [],
        logger: mockLogger,
      };

      const result = generateTextFragmentLink(options);

      expect(result).toHaveDetailedError('GENERATE_LINK_NO_SELECTION', {
        message: 'No selections provided',
        functionName: 'generateTextFragmentLink',
      });
      expect(mockLogger.debug).toHaveBeenCalledWith({ fn: 'generateTextFragmentLink' }, 'No selections provided');
    });

    it('returns error when the single selection is empty', () => {
      const document = createMockDocumentForTest('');
      const emptySelection = mockSelection(0, 5, 0, 5, true);

      const options: GenerateTextFragmentLinkOptions = {
        referencePath: REFERENCE_PATH,
        document,
        selections: [emptySelection],
        logger: mockLogger,
      };

      const result = generateTextFragmentLink(options);

      expect(result).toHaveDetailedError('GENERATE_LINK_SELECTION_EMPTY', {
        message: 'All selections are empty',
        functionName: 'generateTextFragmentLink',
      });
      expect(mockLogger.debug).toHaveBeenCalledWith({ fn: 'generateTextFragmentLink' }, 'All selections are empty');
    });

    it('returns error when multiple selections are present', () => {
      const document = createMockDocumentForTest('');
      const firstSelection = mockSelection(0, 0, 0, 3);
      const secondSelection = mockSelection(1, 0, 1, 3);

      const options: GenerateTextFragmentLinkOptions = {
        referencePath: REFERENCE_PATH,
        document,
        selections: [firstSelection, secondSelection],
        logger: mockLogger,
      };

      const result = generateTextFragmentLink(options);

      expect(result).toHaveDetailedError('GENERATE_TEXT_FRAGMENT_MULTIPLE_SELECTIONS', {
        message: 'Text fragment links require exactly one selection',
        functionName: 'generateTextFragmentLink',
        details: { selectionCount: 2 },
      });
      expect(mockLogger.debug).toHaveBeenCalledWith({ fn: 'generateTextFragmentLink', selectionCount: 2 }, 'Text fragment links require exactly one selection');
    });
  });

  describe('successful link generation', () => {
    it('generates a text fragment link from a unique single-line selection', () => {
      const selectionText = 'const value = 1;';
      const document = createMockDocumentForTest(`line before\n${selectionText}\nline after`);
      const selection = mockSelection(1, 0, 1, selectionText.length);
      const expectedLink = 'src/utils/test.ts:~:text=const%20value%20%3D%201%3B';
      const formatTextFragmentSpy = spyOnFormatTextFragment().mockReturnValue(TextFragmentResult.ok(expectedLink));

      const options: GenerateTextFragmentLinkOptions = {
        referencePath: REFERENCE_PATH,
        document,
        selections: [selection],
        logger: mockLogger,
      };

      const result = generateTextFragmentLink(options);

      expect(formatTextFragmentSpy).toHaveBeenCalledWith(REFERENCE_PATH, { start: selectionText });
      expect(result).toBeSuccessWith((link: string) => {
        expect(link).toBe(expectedLink);
      });
      expect(mockLogger.info).toHaveBeenCalledWith({ fn: 'generateTextFragmentLink', link: expectedLink }, `Generated text fragment link: ${expectedLink}`);
    });

    it('quotes the link when the reference path needs quoting', () => {
      const selectionText = 'const value = 1;';
      const document = createMockDocumentForTest(`line before\n${selectionText}\nline after`);
      const selection = mockSelection(1, 0, 1, selectionText.length);
      const quotedPath = 'src/utils/my test.ts';
      const expectedLink = `${quotedPath}:~:text=const%20value%20%3D%201%3B`;
      spyOnFormatTextFragment().mockReturnValue(TextFragmentResult.ok(expectedLink));

      const options: GenerateTextFragmentLinkOptions = {
        referencePath: quotedPath,
        document,
        selections: [selection],
        logger: mockLogger,
      };

      const result = generateTextFragmentLink(options);

      expect(result).toBeSuccessWith((link: string) => {
        expect(link).toBe(`'${expectedLink}'`);
      });
    });

    it('normalizes CRLF selection text to LF before formatting', () => {
      const document = createMockDocumentForTest('head\r\nfirst\r\nsecond\r\ntail');
      const selection = mockSelection(1, 0, 2, 6);
      const expectedLink = 'src/utils/test.ts:~:text=first%0Asecond';
      const formatTextFragmentSpy = spyOnFormatTextFragment().mockReturnValue(TextFragmentResult.ok(expectedLink));

      const options: GenerateTextFragmentLinkOptions = {
        referencePath: REFERENCE_PATH,
        document,
        selections: [selection],
        logger: mockLogger,
      };

      const result = generateTextFragmentLink(options);

      expect(formatTextFragmentSpy).toHaveBeenCalledWith(REFERENCE_PATH, { start: 'first\nsecond' });
      expect(result).toBeSuccessWith((link: string) => {
        expect(link).toBe(expectedLink);
      });
    });

    it('generates a link for the standalone occurrence of a word that also appears inside another word', () => {
      const document = createMockDocumentForTest('value alue');
      const selection = mockSelection(0, 6, 0, 10);
      const expectedLink = 'src/utils/test.ts:~:text=alue';
      const formatTextFragmentSpy = spyOnFormatTextFragment().mockReturnValue(TextFragmentResult.ok(expectedLink));

      const options: GenerateTextFragmentLinkOptions = {
        referencePath: REFERENCE_PATH,
        document,
        selections: [selection],
        logger: mockLogger,
      };

      const result = generateTextFragmentLink(options);

      expect(formatTextFragmentSpy).toHaveBeenCalledWith(REFERENCE_PATH, { start: 'alue' });
      expect(result).toBeSuccessWith((link: string) => {
        expect(link).toBe(expectedLink);
      });
      expect(mockLogger.info).toHaveBeenCalledWith({ fn: 'generateTextFragmentLink', link: expectedLink }, `Generated text fragment link: ${expectedLink}`);
    });
  });

  describe('error handling', () => {
    it('returns error when selected text occurs more than once in the document', () => {
      const document = createMockDocumentForTest('token and token');
      const selection = mockSelection(0, 0, 0, 5);
      const formatTextFragmentSpy = spyOnFormatTextFragment();

      const options: GenerateTextFragmentLinkOptions = {
        referencePath: REFERENCE_PATH,
        document,
        selections: [selection],
        logger: mockLogger,
      };

      const result = generateTextFragmentLink(options);

      expect(result).toHaveDetailedError('GENERATE_TEXT_FRAGMENT_TEXT_NOT_UNIQUE', {
        message: 'Selected text must be unique to generate a text fragment link',
        functionName: 'generateTextFragmentLink',
        details: { count: 2 },
      });
      expect(formatTextFragmentSpy).not.toHaveBeenCalled();
      expect(mockLogger.debug).toHaveBeenCalledWith({ fn: 'generateTextFragmentLink', count: 2 }, 'Selected text is not unique in document');
    });

    it('generates a link when the exact text occurs once and another occurrence differs by case', () => {
      const document = createMockDocumentForTest('token and Token');
      const selection = mockSelection(0, 0, 0, 5);
      const expectedLink = 'src/utils/test.ts:~:text=token';
      const formatTextFragmentSpy = spyOnFormatTextFragment().mockReturnValue(TextFragmentResult.ok(expectedLink));

      const options: GenerateTextFragmentLinkOptions = {
        referencePath: REFERENCE_PATH,
        document,
        selections: [selection],
        logger: mockLogger,
      };

      const result = generateTextFragmentLink(options);

      expect(formatTextFragmentSpy).toHaveBeenCalledWith(REFERENCE_PATH, { start: 'token' });
      expect(result).toBeSuccessWith((link: string) => {
        expect(link).toBe(expectedLink);
      });
      expect(mockLogger.info).toHaveBeenCalledWith({ fn: 'generateTextFragmentLink', link: expectedLink }, `Generated text fragment link: ${expectedLink}`);
    });

    it('returns error when selected text starts inside a word', () => {
      const document = createMockDocumentForTest('const value = 42;');
      const selection = mockSelection(0, 7, 0, 11);
      const formatTextFragmentSpy = spyOnFormatTextFragment();

      const options: GenerateTextFragmentLinkOptions = {
        referencePath: REFERENCE_PATH,
        document,
        selections: [selection],
        logger: mockLogger,
      };

      const result = generateTextFragmentLink(options);

      expect(result).toHaveDetailedError('GENERATE_TEXT_FRAGMENT_TEXT_NOT_FOUND', {
        message: 'Selected text does not start and end on word boundaries',
        functionName: 'generateTextFragmentLink',
      });
      expect(formatTextFragmentSpy).not.toHaveBeenCalled();
      expect(mockLogger.debug).toHaveBeenCalledWith({ fn: 'generateTextFragmentLink' }, 'Selected text does not resolve on word boundaries');
    });

    it('returns error when the selection starts inside a word and the same text occurs elsewhere', () => {
      const document = createMockDocumentForTest('value alue');
      const selection = mockSelection(0, 1, 0, 5);
      const formatTextFragmentSpy = spyOnFormatTextFragment();

      const options: GenerateTextFragmentLinkOptions = {
        referencePath: REFERENCE_PATH,
        document,
        selections: [selection],
        logger: mockLogger,
      };

      const result = generateTextFragmentLink(options);

      expect(result).toHaveDetailedError('GENERATE_TEXT_FRAGMENT_TEXT_NOT_FOUND', {
        message: 'Selected text does not start and end on word boundaries',
        functionName: 'generateTextFragmentLink',
      });
      expect(formatTextFragmentSpy).not.toHaveBeenCalled();
      expect(mockLogger.debug).toHaveBeenCalledWith(
        { fn: 'generateTextFragmentLink', matchedStart: 6, matchedEnd: 10, selectionStart: 1, selectionEnd: 5 },
        'Selected text resolves to a different location than the selection',
      );
    });

    it('returns the word-boundary error when a mid-word selection also matches at two word-bounded places', () => {
      const document = createMockDocumentForTest('value alue alue');
      const selection = mockSelection(0, 1, 0, 5);
      const formatTextFragmentSpy = spyOnFormatTextFragment();

      const options: GenerateTextFragmentLinkOptions = {
        referencePath: REFERENCE_PATH,
        document,
        selections: [selection],
        logger: mockLogger,
      };

      const result = generateTextFragmentLink(options);

      expect(result).toHaveDetailedError('GENERATE_TEXT_FRAGMENT_TEXT_NOT_FOUND', {
        message: 'Selected text does not start and end on word boundaries',
        functionName: 'generateTextFragmentLink',
      });
      expect(formatTextFragmentSpy).not.toHaveBeenCalled();
      expect(mockLogger.debug).toHaveBeenCalledWith({ fn: 'generateTextFragmentLink', count: 2 }, 'Selected text starts or ends inside a word');
    });

    it('returns the whitespace error when the selection ends inside a run of whitespace', () => {
      const document = createMockDocumentForTest('foo  ');
      const selection = mockSelection(0, 0, 0, 4);
      const formatTextFragmentSpy = spyOnFormatTextFragment();

      const options: GenerateTextFragmentLinkOptions = {
        referencePath: REFERENCE_PATH,
        document,
        selections: [selection],
        logger: mockLogger,
      };

      const result = generateTextFragmentLink(options);

      expect(result).toHaveDetailedError('GENERATE_TEXT_FRAGMENT_SELECTION_IN_WHITESPACE_RUN', {
        message: 'Selected text starts or ends inside a run of whitespace',
        functionName: 'generateTextFragmentLink',
      });
      expect(formatTextFragmentSpy).not.toHaveBeenCalled();
      expect(mockLogger.debug).toHaveBeenCalledWith(
        { fn: 'generateTextFragmentLink', matchedStart: 0, matchedEnd: 5, selectionStart: 0, selectionEnd: 4 },
        'Selected text starts or ends inside a run of whitespace',
      );
    });

    it('returns error when selected text occurs more than the candidate maximum', () => {
      const repeatedText = Array.from({ length: 11 }, () => 'dup').join(' ');
      const document = createMockDocumentForTest(repeatedText);
      const selection = mockSelection(0, 0, 0, 3);
      const formatTextFragmentSpy = spyOnFormatTextFragment();

      const options: GenerateTextFragmentLinkOptions = {
        referencePath: REFERENCE_PATH,
        document,
        selections: [selection],
        logger: mockLogger,
      };

      const result = generateTextFragmentLink(options);

      expect(result).toHaveDetailedError('GENERATE_TEXT_FRAGMENT_TEXT_NOT_UNIQUE', {
        message: 'Selected text must be unique to generate a text fragment link',
        functionName: 'generateTextFragmentLink',
        details: { maximum: 10 },
      });
      expect(formatTextFragmentSpy).not.toHaveBeenCalled();
      expect(mockLogger.debug).toHaveBeenCalledWith({ fn: 'generateTextFragmentLink', maximum: 10 }, 'Selected text matches more than the candidate maximum');
    });

    it('propagates an unexpected matcher failure', () => {
      const selectionText = 'const value = 1;';
      const document = createMockDocumentForTest(selectionText);
      const selection = mockSelection(0, 0, 0, selectionText.length);
      const matcherError = new TextFragmentError({
        code: TextFragmentErrorCodes.PARSE_TEXT_FRAGMENT_EMPTY_TERM,
        message: 'Matcher rejected the directive',
        functionName: 'matchTextFragmentInDocument',
      });
      const matchSpy = jest.spyOn(textFragmentPolicy, 'matchTextFragmentInDocument').mockReturnValueOnce(TextFragmentResult.err(matcherError));

      const options: GenerateTextFragmentLinkOptions = {
        referencePath: REFERENCE_PATH,
        document,
        selections: [selection],
        logger: mockLogger,
      };

      const result = generateTextFragmentLink(options);

      expect(result).toHaveDetailedError('PARSE_TEXT_FRAGMENT_EMPTY_TERM', {
        message: 'Matcher rejected the directive',
        functionName: 'matchTextFragmentInDocument',
      });
      expect(matchSpy).toHaveBeenCalledWith(selectionText, { start: selectionText });
      expect(mockLogger.error).toHaveBeenCalledWith({ fn: 'generateTextFragmentLink', error: matcherError }, 'Failed to match selected text');
    });

    it('propagates the error when formatTextFragment fails', () => {
      const selectionText = 'const value = 1;';
      const document = createMockDocumentForTest(`line before\n${selectionText}\nline after`);
      const selection = mockSelection(1, 0, 1, selectionText.length);
      const formatError = new TextFragmentError({
        code: TextFragmentErrorCodes.PARSE_LINK_TOO_LONG,
        message: 'Link exceeds maximum length of 3000 characters',
        functionName: 'formatTextFragment',
      });
      spyOnFormatTextFragment().mockReturnValue(TextFragmentResult.err(formatError));

      const options: GenerateTextFragmentLinkOptions = {
        referencePath: REFERENCE_PATH,
        document,
        selections: [selection],
        logger: mockLogger,
      };

      const result = generateTextFragmentLink(options);

      expect(result).toHaveDetailedError('PARSE_LINK_TOO_LONG', {
        message: 'Link exceeds maximum length of 3000 characters',
        functionName: 'formatTextFragment',
      });
      expect(mockLogger.error).toHaveBeenCalledWith({ fn: 'generateTextFragmentLink', error: formatError }, 'Failed to generate text fragment link');
    });
  });
});
