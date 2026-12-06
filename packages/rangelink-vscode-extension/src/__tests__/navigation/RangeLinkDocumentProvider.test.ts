import { RangeLinkDocumentProvider } from '../../navigation/RangeLinkDocumentProvider';
import type { RangeLinkNavigationHandler } from '../../navigation/RangeLinkNavigationHandler';
import {
  createMockCancellationToken,
  createMockDetectedLink,
  createMockDocument,
  createMockNavigationHandler,
  createMockPositionAt,
  createMockText,
  createMockUri,
  createMockVscodeAdapter,
  spyOnFindLinksInText,
  type VscodeAdapterWithTestHooks,
} from '../helpers';

import type { Logger } from '@couimet/logger-contract';
import { createMockLogger } from '@couimet/logger-contract-testing';
import { DEFAULT_DELIMITERS, LinkType, ParsedLink, SelectionType } from 'rangelink-core-ts';
import type { ParsedTextFragment } from 'text-fragment-ts';
import * as vscode from 'vscode';

const GET_DELIMITERS = () => DEFAULT_DELIMITERS;

describe('RangeLinkDocumentProvider', () => {
  let provider: RangeLinkDocumentProvider;
  let mockAdapter: VscodeAdapterWithTestHooks;
  let mockLogger: Logger;
  let mockHandler: jest.Mocked<RangeLinkNavigationHandler>;
  let mockFindLinksInText: jest.SpyInstance;

  beforeEach(() => {
    mockLogger = createMockLogger();
    mockAdapter = createMockVscodeAdapter();
    mockHandler = createMockNavigationHandler();
    mockFindLinksInText = spyOnFindLinksInText().mockReturnValue([]);
    provider = new RangeLinkDocumentProvider(mockHandler, GET_DELIMITERS, mockAdapter, mockLogger);
  });

  describe('provideDocumentLinks', () => {
    it('should map detected link to document link', () => {
      mockFindLinksInText.mockReturnValue([createMockDetectedLink()]);

      const document = createMockDocument({
        getText: createMockText('Check src/file.ts#L10'),
        uri: createMockUri('/test/file.ts'),
        positionAt: createMockPositionAt(),
      });
      const token = createMockCancellationToken();
      const links = provider.provideDocumentLinks(document, token) as vscode.DocumentLink[];

      expect(links).toHaveLength(1);
      expect(links[0].tooltip).toBe('Open src/file.ts:10 \u2022 RangeLink');
      expect(mockFindLinksInText).toHaveBeenCalledWith('Check src/file.ts#L10', DEFAULT_DELIMITERS, mockLogger, token);
      expect(mockLogger.debug).toHaveBeenCalledWith(
        {
          fn: 'RangeLinkDocumentProvider.provideDocumentLinks',
          documentUri: 'file:///test/file.ts',
          linksFound: 1,
        },
        'Found 1 RangeLinks in document',
      );
    });

    it('should create command URI with encoded arguments', () => {
      const detected = createMockDetectedLink();
      mockFindLinksInText.mockReturnValue([detected]);

      const document = createMockDocument({
        getText: createMockText('Check src/file.ts#L10'),
        uri: createMockUri('/test/file.ts'),
        positionAt: createMockPositionAt(),
      });
      const token = createMockCancellationToken();
      const links = provider.provideDocumentLinks(document, token) as vscode.DocumentLink[];

      const expectedArgs = encodeURIComponent(JSON.stringify({ linkText: detected.linkText, parsed: detected.parsed }));
      expect(links[0].target).toBeDefined();
      expect(links[0].target!.toString()).toBe(`command:rangelink.handleDocumentLinkClick?${expectedArgs}`);
    });

    it('should map multiple detected links', () => {
      const parsed2: ParsedLink = {
        path: 'src/b.ts',
        quotedPath: 'src/b.ts',
        start: { line: 2 },
        end: { line: 3 },
        linkType: LinkType.Regular,
        selectionType: SelectionType.Normal,
      };
      mockFindLinksInText.mockReturnValue([
        createMockDetectedLink(),
        createMockDetectedLink({
          linkText: 'src/b.ts#L2-L3',
          startIndex: 30,
          length: 14,
          parsed: parsed2,
        }),
      ]);

      const document = createMockDocument({
        getText: createMockText('First: src/file.ts#L10 and second: src/b.ts#L2-L3'),
        uri: createMockUri('/test/file.ts'),
        positionAt: createMockPositionAt(),
      });
      const token = createMockCancellationToken();
      const links = provider.provideDocumentLinks(document, token) as vscode.DocumentLink[];

      expect(links).toHaveLength(2);
      expect(mockLogger.debug).toHaveBeenCalledWith(
        {
          fn: 'RangeLinkDocumentProvider.provideDocumentLinks',
          documentUri: 'file:///test/file.ts',
          linksFound: 2,
        },
        'Found 2 RangeLinks in document',
      );
    });

    it('should create a text fragment link with the fragment tooltip', () => {
      mockFindLinksInText.mockReturnValue([
        createMockDetectedLink(),
        createMockDetectedLink({
          linkText: 'src/a.ts:~:text=foo',
          startIndex: 30,
          length: 19,
          parsed: { path: 'src/a.ts', directive: { start: 'foo' } },
        }),
      ]);

      const document = createMockDocument({
        getText: createMockText('First: src/file.ts#L10 and second: src/a.ts:~:text=foo'),
        uri: createMockUri('/test/file.ts'),
        positionAt: createMockPositionAt(),
      });
      const token = createMockCancellationToken();
      const links = provider.provideDocumentLinks(document, token) as vscode.DocumentLink[];

      expect(links).toHaveLength(2);
      expect(links[0].tooltip).toBe('Open src/file.ts:10 • RangeLink');
      // Negative: the text fragment link must not reuse the numeric tooltip.
      expect(links[1].tooltip).toStrictEqual('Fragment "foo" in src/a.ts • RangeLink');
      expect({ start: links[1].range.start, end: links[1].range.end }).toStrictEqual({
        start: { line: 0, character: 30 },
        end: { line: 0, character: 49 },
      });
      expect(mockLogger.debug).toHaveBeenCalledWith(
        {
          fn: 'RangeLinkDocumentProvider.provideDocumentLinks',
          documentUri: 'file:///test/file.ts',
          linksFound: 2,
        },
        'Found 2 RangeLinks in document',
      );
    });

    it('should return empty array when no links detected', () => {
      mockFindLinksInText.mockReturnValue([]);

      const document = createMockDocument({
        getText: createMockText(''),
        uri: createMockUri('/test/file.ts'),
        positionAt: createMockPositionAt(),
      });
      const token = createMockCancellationToken();
      const links = provider.provideDocumentLinks(document, token) as vscode.DocumentLink[];

      expect(links).toHaveLength(0);
      expect(mockLogger.debug).toHaveBeenCalledWith(
        {
          fn: 'RangeLinkDocumentProvider.provideDocumentLinks',
          documentUri: 'file:///test/file.ts',
          linksFound: 0,
        },
        'Found 0 RangeLinks in document',
      );
    });

    it('should pass cancellation token to findLinksInText', () => {
      mockFindLinksInText.mockReturnValue([]);

      const document = createMockDocument({
        getText: createMockText('src/a.ts#L1'),
        uri: createMockUri('/test/file.ts'),
        positionAt: createMockPositionAt(),
      });
      const token = createMockCancellationToken(true);
      provider.provideDocumentLinks(document, token);

      expect(mockFindLinksInText).toHaveBeenCalledWith('src/a.ts#L1', DEFAULT_DELIMITERS, mockLogger, token);
      expect(mockLogger.debug).toHaveBeenCalledWith(
        {
          fn: 'RangeLinkDocumentProvider.provideDocumentLinks',
          documentUri: 'file:///test/file.ts',
          linksFound: 0,
        },
        'Found 0 RangeLinks in document',
      );
    });
  });

  describe('handleLinkClick', () => {
    it('should delegate to handler.navigateToRangeLink', async () => {
      const mockParsed: ParsedLink = {
        path: 'src/file.ts',
        quotedPath: 'src/file.ts',
        start: { line: 10 },
        end: { line: 10 },
        linkType: LinkType.Regular,
        selectionType: SelectionType.Normal,
      };
      const linkText = 'src/file.ts#L10';
      mockHandler.navigateToRangeLink.mockResolvedValue(undefined);

      await provider.handleLinkClick({ linkText, parsed: mockParsed });

      expect(mockHandler.navigateToRangeLink).toHaveBeenCalledTimes(1);
      expect(mockHandler.navigateToRangeLink).toHaveBeenCalledWith(mockParsed, linkText);
    });

    it('should delegate text fragment parsed links to handler.navigateToTextFragmentLink', async () => {
      const mockParsed: ParsedTextFragment = {
        path: 'src/file.ts',
        directive: { start: 'function' },
      };
      const linkText = 'src/file.ts:~:text=function';
      mockHandler.navigateToTextFragmentLink.mockResolvedValue(undefined);

      await provider.handleLinkClick({ linkText, parsed: mockParsed });

      expect(mockHandler.navigateToTextFragmentLink).toHaveBeenCalledTimes(1);
      expect(mockHandler.navigateToTextFragmentLink).toHaveBeenCalledWith(mockParsed, linkText);
      expect(mockHandler.navigateToRangeLink).not.toHaveBeenCalled();
    });

    it('should handle navigation errors gracefully', async () => {
      const mockParsed: ParsedLink = {
        path: 'src/file.ts',
        quotedPath: 'src/file.ts',
        start: { line: 10 },
        end: { line: 10 },
        linkType: LinkType.Regular,
        selectionType: SelectionType.Normal,
      };
      const linkText = 'src/file.ts#L10';
      const mockError = new Error('Navigation failed');
      mockHandler.navigateToRangeLink.mockRejectedValue(mockError);

      await provider.handleLinkClick({ linkText, parsed: mockParsed });

      expect(mockHandler.navigateToRangeLink).toHaveBeenCalledWith(mockParsed, linkText);
      expect(mockLogger.debug).toHaveBeenCalledWith(
        {
          fn: 'RangeLinkDocumentProvider.handleLinkClick',
          linkText: 'src/file.ts#L10',
          error: mockError,
        },
        'Document link handling completed with error (already handled by navigation handler)',
      );
    });

    it('should not re-throw handler errors', async () => {
      const mockParsed: ParsedLink = {
        path: 'src/file.ts',
        quotedPath: 'src/file.ts',
        start: { line: 10 },
        end: { line: 10 },
        linkType: LinkType.Regular,
        selectionType: SelectionType.Normal,
      };
      mockHandler.navigateToRangeLink.mockRejectedValue(new Error('Failed'));

      await expect(provider.handleLinkClick({ linkText: 'src/file.ts#L10', parsed: mockParsed })).resolves.toBeUndefined();
    });
  });
});
