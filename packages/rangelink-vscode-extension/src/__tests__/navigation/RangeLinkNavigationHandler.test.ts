import type { ConfigReader } from '../../config/ConfigReader';
import { pickFilenameCandidate } from '../../navigation/pickFilenameCandidate';
import { RangeLinkNavigationHandler } from '../../navigation/RangeLinkNavigationHandler';
import { PathFormat } from '../../types/PathFormat';
import {
  createMockConfigReader,
  createMockDocument,
  createMockEditor,
  createMockLineAt,
  createMockPosition,
  createMockRange,
  createMockText,
  createMockUntitledUri,
  createMockUri,
  createMockVscodeAdapter,
  createWindowOptionsForEditor,
  type VscodeAdapterWithTestHooks,
} from '../helpers';

import type { Logger } from '@couimet/logger-contract';
import { createMockLogger } from '@couimet/logger-contract-testing';
import { DEFAULT_DELIMITERS, LinkType, ParsedLink, SelectionType } from 'rangelink-core-ts';
import type { ParsedTextFragment } from 'text-fragment-ts';

jest.mock('../../navigation/pickFilenameCandidate');

const GET_DELIMITERS = () => DEFAULT_DELIMITERS;

/**
 * Build a mock document.positionAt for the given raw text.
 *
 * Maps a raw character offset (as returned by the text-fragment matcher) to a
 * Position by scanning line starts, treating `\n` (and a preceding `\r`) as the
 * line break. This mirrors how a real TextDocument maps offsets that count the
 * EOL characters.
 */
const createPositionAtForText = (text: string): jest.Mock => {
  const lineStarts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') {
      lineStarts.push(i + 1);
    }
  }
  return jest.fn((offset: number) => {
    let line = lineStarts.length - 1;
    for (let l = 0; l < lineStarts.length - 1; l++) {
      if (offset < lineStarts[l + 1]) {
        line = l;
        break;
      }
    }
    return createMockPosition({ line, character: offset - lineStarts[line] });
  });
};

describe('RangeLinkNavigationHandler', () => {
  let handler: RangeLinkNavigationHandler;
  let mockLogger: Logger;
  let mockAdapter: VscodeAdapterWithTestHooks;
  let mockConfigReader: jest.Mocked<ConfigReader>;
  let mockDocument: ReturnType<typeof createMockDocument>;
  let mockEditor: ReturnType<typeof createMockEditor>;

  beforeEach(() => {
    mockLogger = createMockLogger();
    mockAdapter = createMockVscodeAdapter();
    mockConfigReader = createMockConfigReader();
    handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);
  });

  describe('Single Position Selection Extension', () => {
    let createSelectionSpy: jest.SpyInstance;

    beforeEach(() => {
      mockDocument = createMockDocument({
        getText: createMockText('const x = 42; // Sample line content'),
        uri: createMockUri('/test/file.ts'),
        lineCount: 100,
        lineAt: createMockLineAt('const x = 42; // Sample line content'),
      });

      mockEditor = createMockEditor({
        document: mockDocument,
      });

      mockAdapter = createMockVscodeAdapter({
        windowOptions: createWindowOptionsForEditor(mockEditor),
        workspaceOptions: {
          openTextDocument: jest.fn().mockImplementation((uri: unknown) => Promise.resolve({ uri })),
        },
      });
      jest.spyOn(mockAdapter, 'resolveWorkspacePath').mockResolvedValue({
        uri: createMockUri('/test/file.ts'),
        resolvedVia: PathFormat.WorkspaceRelative,
      });

      createSelectionSpy = jest.spyOn(mockAdapter, 'createSelection');
      handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);
    });

    it('should extend single-position selection by 1 character (normal case)', async () => {
      // Arrange: Single position at line 32, char 1
      const parsed: ParsedLink = {
        path: 'file.ts',
        quotedPath: 'file.ts',
        start: { line: 32, character: 1 },
        end: { line: 32, character: 1 }, // Same position
        linkType: LinkType.Regular,
        selectionType: SelectionType.Normal,
      };
      const linkText = 'file.ts#L32C1';

      // Act
      await handler.navigateToRangeLink(parsed, linkText);

      // Assert: Should log extension
      expect(mockLogger.debug).toHaveBeenCalledWith(
        {
          fn: 'RangeLinkNavigationHandler.navigateToRangeLink',
          linkText: 'file.ts#L32C1',
          originalPos: '32:1',
          extendedTo: '32:2',
          reason: 'single-position selection needs visibility',
        },
        'Extended single-position selection by 1 character',
      );

      // Should call adapter's createSelection with extended positions (31,0) to (31,1) in 0-indexed coords
      expect(createSelectionSpy).toHaveBeenCalledWith({ line: 31, character: 0 }, { line: 31, character: 1 });
    });

    it('should NOT extend when at end of line', async () => {
      // Arrange: Mock line with specific length
      mockDocument.lineAt = createMockLineAt('short'); // 5 characters (0-4)

      const parsed: ParsedLink = {
        path: 'file.ts',
        quotedPath: 'file.ts',
        start: { line: 10, character: 6 }, // After "short" (position 6 = after all chars)
        end: { line: 10, character: 6 },
        linkType: LinkType.Regular,
        selectionType: SelectionType.Normal,
      };
      const linkText = 'file.ts#L10C6';

      // Act
      await handler.navigateToRangeLink(parsed, linkText);

      // Assert: Should log that it's keeping cursor only
      expect(mockLogger.debug).toHaveBeenCalledWith(
        {
          fn: 'RangeLinkNavigationHandler.navigateToRangeLink',
          linkText: 'file.ts#L10C6',
          position: '10:6',
          lineLength: 5,
          reason: 'end of line',
        },
        'Single-position selection at line boundary - keeping cursor only',
      );

      // Should NOT extend - selection remains at same position (clamped to lineLength)
      expect(createSelectionSpy).toHaveBeenCalledWith(
        { line: 9, character: 5 },
        { line: 9, character: 5 }, // Same position
      );
    });

    it('should NOT extend on empty line', async () => {
      // Arrange: Mock empty line
      mockDocument.lineAt = createMockLineAt(''); // Empty line

      const parsed: ParsedLink = {
        path: 'file.ts',
        quotedPath: 'file.ts',
        start: { line: 5, character: 1 },
        end: { line: 5, character: 1 },
        linkType: LinkType.Regular,
        selectionType: SelectionType.Normal,
      };
      const linkText = 'file.ts#L5C1';

      // Act
      await handler.navigateToRangeLink(parsed, linkText);

      // Assert: Should log that it's an empty line
      expect(mockLogger.debug).toHaveBeenCalledWith(
        {
          fn: 'RangeLinkNavigationHandler.navigateToRangeLink',
          linkText: 'file.ts#L5C1',
          position: '5:1',
          lineLength: 0,
          reason: 'empty line',
        },
        'Single-position selection at line boundary - keeping cursor only',
      );
    });

    it('should select entire line for line-only notation (no character specified)', async () => {
      // Arrange: Single line position - this is full-line selection, not single-position
      const parsed: ParsedLink = {
        path: 'file.ts',
        quotedPath: 'file.ts',
        start: { line: 20 }, // No char specified = full line
        end: { line: 20 },
        linkType: LinkType.Regular,
        selectionType: SelectionType.Normal,
      };
      const linkText = 'file.ts#L20';

      // Act
      await handler.navigateToRangeLink(parsed, linkText);

      // Assert: Should log full-line selection (NOT single-position extension)
      expect(mockLogger.debug).toHaveBeenCalledWith(
        {
          fn: 'RangeLinkNavigationHandler.navigateToRangeLink',
          linkText: 'file.ts#L20',
          startLine: 20,
          endLine: 20,
          endLineLength: 36,
          reason: 'full-line selection detected',
        },
        'Extended selection to full line(s)',
      );

      // Should create selection from start of line to end of line
      // Line content is 'const x = 42; // Sample line content' (36 chars)
      expect(createSelectionSpy).toHaveBeenCalledWith({ line: 19, character: 0 }, { line: 19, character: 36 });
    });

    it('should select from start of first line to end of last line for multi-line range', async () => {
      // Arrange: Multi-line range with no chars specified = full-line selection
      const parsed: ParsedLink = {
        path: 'file.ts',
        quotedPath: 'file.ts',
        start: { line: 10 },
        end: { line: 20 }, // Different line, no char = full lines
        linkType: LinkType.Regular,
        selectionType: SelectionType.Normal,
      };
      const linkText = 'file.ts#L10-L20';

      // Act
      await handler.navigateToRangeLink(parsed, linkText);

      // Assert: Should log full-line selection
      expect(mockLogger.debug).toHaveBeenCalledWith(
        {
          fn: 'RangeLinkNavigationHandler.navigateToRangeLink',
          linkText: 'file.ts#L10-L20',
          startLine: 10,
          endLine: 20,
          endLineLength: 36,
          reason: 'full-line selection detected',
        },
        'Extended selection to full line(s)',
      );

      // Should NOT trigger single-position extension
      expect(mockLogger.debug).not.toHaveBeenCalledWith(expect.any(Object), 'Extended single-position selection by 1 character');

      // Should create selection from start of line 10 to END of line 20
      expect(createSelectionSpy).toHaveBeenCalledWith({ line: 9, character: 0 }, { line: 19, character: 36 });
    });

    it('should NOT use full-line selection when start has explicit char (#L10C5-L15)', async () => {
      // Arrange: Explicit start char means NOT full-line selection
      const parsed: ParsedLink = {
        path: 'file.ts',
        quotedPath: 'file.ts',
        start: { line: 10, character: 5 }, // Explicit char
        end: { line: 15 }, // No char
        linkType: LinkType.Regular,
        selectionType: SelectionType.Normal,
      };
      const linkText = 'file.ts#L10C5-L15';

      // Act
      await handler.navigateToRangeLink(parsed, linkText);

      // Assert: Should NOT log full-line selection (start.character is defined)
      expect(mockLogger.debug).not.toHaveBeenCalledWith(expect.any(Object), 'Extended selection to full line(s)');

      // Should create selection from L10C5 to L15C0 (end defaults to 0)
      expect(createSelectionSpy).toHaveBeenCalledWith({ line: 9, character: 4 }, { line: 14, character: 0 });
    });

    it('should NOT use full-line selection when end has explicit char (#L10-L15C10)', async () => {
      // Arrange: Explicit end char means NOT full-line selection
      const parsed: ParsedLink = {
        path: 'file.ts',
        quotedPath: 'file.ts',
        start: { line: 10 }, // No char
        end: { line: 15, character: 10 }, // Explicit char
        linkType: LinkType.Regular,
        selectionType: SelectionType.Normal,
      };
      const linkText = 'file.ts#L10-L15C10';

      // Act
      await handler.navigateToRangeLink(parsed, linkText);

      // Assert: Should NOT log full-line selection (end.character is defined)
      expect(mockLogger.debug).not.toHaveBeenCalledWith(expect.any(Object), 'Extended selection to full line(s)');

      // Should create selection from L10C0 to L15C10
      expect(createSelectionSpy).toHaveBeenCalledWith({ line: 9, character: 0 }, { line: 14, character: 9 });
    });

    it('should handle full-line selection on empty line', async () => {
      // Arrange: Mock empty line
      mockDocument.lineAt = createMockLineAt('');

      const parsed: ParsedLink = {
        path: 'file.ts',
        quotedPath: 'file.ts',
        start: { line: 5 },
        end: { line: 5 },
        linkType: LinkType.Regular,
        selectionType: SelectionType.Normal,
      };
      const linkText = 'file.ts#L5';

      // Act
      await handler.navigateToRangeLink(parsed, linkText);

      // Assert: Should still log full-line selection with length 0
      expect(mockLogger.debug).toHaveBeenCalledWith(
        {
          fn: 'RangeLinkNavigationHandler.navigateToRangeLink',
          linkText: 'file.ts#L5',
          startLine: 5,
          endLine: 5,
          endLineLength: 0,
          reason: 'full-line selection detected',
        },
        'Extended selection to full line(s)',
      );

      // Selection from 0 to 0 (empty line)
      expect(createSelectionSpy).toHaveBeenCalledWith({ line: 4, character: 0 }, { line: 4, character: 0 });
    });

    it('should call revealRange with createRange result and InCenterIfOutsideViewport (value 2)', async () => {
      // Arrange: Multi-line selection to avoid single-position extension path
      // Define 1-indexed values as they appear in the link
      const startLine = 10;
      const startChar = 5;
      const endLine = 15;
      const endChar = 10;

      const parsed: ParsedLink = {
        path: 'file.ts',
        quotedPath: 'file.ts',
        start: { line: startLine, character: startChar },
        end: { line: endLine, character: endChar },
        linkType: LinkType.Regular,
        selectionType: SelectionType.Normal,
      };

      const mockVsStart = createMockPosition({
        line: startLine - 1,
        character: startChar - 1,
      });
      const mockVsEnd = createMockPosition({
        line: endLine - 1,
        character: endChar - 1,
      });
      const mockRange = createMockRange({ start: mockVsStart, end: mockVsEnd });

      const createPositionSpy = jest.spyOn(mockAdapter, 'createPosition').mockReturnValueOnce(mockVsStart).mockReturnValueOnce(mockVsEnd);

      const createRangeSpy = jest.spyOn(mockAdapter, 'createRange').mockReturnValue(mockRange);

      // Act
      await handler.navigateToRangeLink(parsed, `file.ts#L${startLine}C${startChar}-L${endLine}C${endChar}`);

      expect(createPositionSpy).toHaveBeenCalledTimes(2);
      expect(createPositionSpy).toHaveBeenNthCalledWith(1, startLine - 1, startChar - 1);
      expect(createPositionSpy).toHaveBeenNthCalledWith(2, endLine - 1, endChar - 1);

      expect(createRangeSpy).toHaveBeenCalledTimes(1);
      expect(createRangeSpy).toHaveBeenCalledWith(mockVsStart, mockVsEnd);

      expect(mockEditor.revealRange).toHaveBeenCalledTimes(1);
      expect(mockEditor.revealRange).toHaveBeenCalledWith(mockRange, 2);
    });
  });

  describe('Filename candidates', () => {
    it('should navigate to the picked candidate when resolveWorkspacePath returns candidates', async () => {
      const parsed: ParsedLink = {
        path: 'index.ts',
        quotedPath: 'index.ts',
        start: { line: 1 },
        end: { line: 1 },
        linkType: LinkType.Regular,
        selectionType: SelectionType.Normal,
      };

      const candidate1 = createMockUri('/workspace/index.ts');
      const candidate2 = createMockUri('/workspace/src/index.ts');
      const navDocument = createMockDocument({
        uri: createMockUri('/workspace/src/index.ts'),
        getText: createMockText('const x = 1'),
        lineCount: 100,
        lineAt: createMockLineAt('const x = 1'),
      });
      const navEditor = createMockEditor({ document: navDocument });
      mockAdapter = createMockVscodeAdapter({
        windowOptions: createWindowOptionsForEditor(navEditor),
      });
      const resolveSpy = jest.spyOn(mockAdapter, 'resolveWorkspacePath').mockResolvedValue({ candidates: [candidate1, candidate2] });
      const showTextDocumentSpy = jest.spyOn(mockAdapter, 'showTextDocument').mockResolvedValue(navEditor);
      const findOpenUntitledFileSpy = jest.spyOn(mockAdapter, 'findOpenUntitledFile');
      (pickFilenameCandidate as jest.Mock).mockResolvedValue(candidate2);
      handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);

      await handler.navigateToRangeLink(parsed, 'index.ts#L1');

      expect(resolveSpy).toHaveBeenCalledWith('index.ts', { start: { line: 1 }, end: { line: 1 } });
      expect(pickFilenameCandidate).toHaveBeenCalledWith(mockAdapter, [candidate1, candidate2], mockLogger);
      expect(showTextDocumentSpy).toHaveBeenCalledWith(candidate2);
      expect(findOpenUntitledFileSpy).not.toHaveBeenCalled();
      expect(mockLogger.info).toHaveBeenCalledWith(
        {
          fn: 'RangeLinkNavigationHandler.navigateToRangeLink',
          linkText: 'index.ts#L1',
          finalSelection: { anchorLine: 0, anchorChar: 0, activeLine: 0, activeChar: 11 },
        },
        'Navigation completed successfully',
      );
    });

    it('should cancel navigation when the filename picker is dismissed', async () => {
      const parsed: ParsedLink = {
        path: 'index.ts',
        quotedPath: 'index.ts',
        start: { line: 1 },
        end: { line: 1 },
        linkType: LinkType.Regular,
        selectionType: SelectionType.Normal,
      };

      const candidate1 = createMockUri('/workspace/index.ts');
      const candidate2 = createMockUri('/workspace/src/index.ts');
      mockAdapter = createMockVscodeAdapter();
      jest.spyOn(mockAdapter, 'resolveWorkspacePath').mockResolvedValue({ candidates: [candidate1, candidate2] });
      const showTextDocumentSpy = jest.spyOn(mockAdapter, 'showTextDocument');
      const findOpenUntitledFileSpy = jest.spyOn(mockAdapter, 'findOpenUntitledFile');
      const showWarningMessageSpy = jest.spyOn(mockAdapter, 'showWarningMessage');
      (pickFilenameCandidate as jest.Mock).mockResolvedValue(undefined);
      handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);

      await handler.navigateToRangeLink(parsed, 'index.ts#L1');

      expect(pickFilenameCandidate).toHaveBeenCalledWith(mockAdapter, [candidate1, candidate2], mockLogger);
      expect(showTextDocumentSpy).not.toHaveBeenCalled();
      expect(findOpenUntitledFileSpy).not.toHaveBeenCalled();
      expect(showWarningMessageSpy).not.toHaveBeenCalled();
      expect(mockLogger.debug).toHaveBeenCalledWith(
        {
          fn: 'RangeLinkNavigationHandler.navigateToRangeLink',
          linkText: 'index.ts#L1',
          path: 'index.ts',
        },
        'Filename picker dismissed, navigation cancelled',
      );
    });
  });

  describe('Untitled File Fallback (Issue #101)', () => {
    describe('when file does not exist on disk BUT is open as untitled', () => {
      it('should find and navigate to open untitled file "Untitled-1"', async () => {
        const parsed: ParsedLink = {
          path: 'Untitled-1',
          quotedPath: 'Untitled-1',
          start: { line: 10 },
          end: { line: 10 },
          linkType: LinkType.Regular,
          selectionType: SelectionType.Normal,
        };
        const linkText = 'Untitled-1#L10';

        const untitledUri = createMockUntitledUri('untitled:/1');
        const mockDocument = createMockDocument({
          uri: untitledUri,
          getText: createMockText('open untitled file content'),
          lineAt: createMockLineAt('open untitled file content'),
        });
        const mockEditor = createMockEditor({ document: mockDocument });

        const mockShowWarningMessage = jest.fn().mockResolvedValue(undefined);
        const mockShowInformationMessage = jest.fn().mockResolvedValue(undefined);
        mockAdapter = createMockVscodeAdapter({
          windowOptions: {
            showWarningMessage: mockShowWarningMessage,
            showInformationMessage: mockShowInformationMessage,
          },
          workspaceOptions: { openTextDocument: jest.fn().mockResolvedValue(mockDocument) },
        });
        jest.spyOn(mockAdapter, 'resolveWorkspacePath').mockResolvedValue(undefined);
        jest.spyOn(mockAdapter, 'findOpenUntitledFile').mockReturnValue(untitledUri);
        jest.spyOn(mockAdapter, 'showTextDocument').mockResolvedValue(mockEditor);
        handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);

        await handler.navigateToRangeLink(parsed, linkText);

        expect(mockAdapter.findOpenUntitledFile).toHaveBeenCalledWith('Untitled-1');
        expect(mockShowWarningMessage).not.toHaveBeenCalled();
        expect(mockShowInformationMessage).toHaveBeenCalledWith('Navigated to Untitled-1 @ 10');
        expect(mockLogger.info).toHaveBeenCalledWith(
          {
            fn: 'RangeLinkNavigationHandler.navigateToRangeLink',
            linkText: 'Untitled-1#L10',
            path: 'Untitled-1',
            uri: 'untitled:/1',
          },
          'Found open untitled file, navigating',
        );
      });

      it('should find and navigate to open untitled file "Untitled-2"', async () => {
        const parsed: ParsedLink = {
          path: 'Untitled-2',
          quotedPath: 'Untitled-2',
          start: { line: 5 },
          end: { line: 5 },
          linkType: LinkType.Regular,
          selectionType: SelectionType.Normal,
        };

        const untitledUri = createMockUntitledUri('untitled:/2');
        const mockDocument = createMockDocument({
          uri: untitledUri,
          getText: createMockText('content'),
          lineAt: createMockLineAt('content'),
        });
        const mockEditor = createMockEditor({ document: mockDocument });

        const mockShowWarningMessage = jest.fn().mockResolvedValue(undefined);
        mockAdapter = createMockVscodeAdapter({
          windowOptions: { showWarningMessage: mockShowWarningMessage },
          workspaceOptions: { openTextDocument: jest.fn().mockResolvedValue(mockDocument) },
        });
        jest.spyOn(mockAdapter, 'resolveWorkspacePath').mockResolvedValue(undefined);
        jest.spyOn(mockAdapter, 'findOpenUntitledFile').mockReturnValue(untitledUri);
        jest.spyOn(mockAdapter, 'showTextDocument').mockResolvedValue(mockEditor);
        handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);

        await handler.navigateToRangeLink(parsed, 'Untitled-2#L5');

        expect(mockAdapter.findOpenUntitledFile).toHaveBeenCalledWith('Untitled-2');
        expect(mockShowWarningMessage).not.toHaveBeenCalled();
      });

      it('should find non-English untitled file (locale-independent)', async () => {
        const parsed: ParsedLink = {
          path: 'Sans titre-1',
          quotedPath: 'Sans titre-1',
          start: { line: 3 },
          end: { line: 3 },
          linkType: LinkType.Regular,
          selectionType: SelectionType.Normal,
        };

        const untitledUri = createMockUntitledUri('untitled:Sans titre-1');
        const mockDocument = createMockDocument({
          uri: untitledUri,
          getText: createMockText('contenu du fichier'),
          lineAt: createMockLineAt('contenu du fichier'),
        });
        const mockEditor = createMockEditor({ document: mockDocument });

        const mockShowWarningMessage = jest.fn().mockResolvedValue(undefined);
        const mockShowInformationMessage = jest.fn().mockResolvedValue(undefined);
        mockAdapter = createMockVscodeAdapter({
          windowOptions: {
            showWarningMessage: mockShowWarningMessage,
            showInformationMessage: mockShowInformationMessage,
          },
          workspaceOptions: { openTextDocument: jest.fn().mockResolvedValue(mockDocument) },
        });
        jest.spyOn(mockAdapter, 'resolveWorkspacePath').mockResolvedValue(undefined);
        jest.spyOn(mockAdapter, 'findOpenUntitledFile').mockReturnValue(untitledUri);
        jest.spyOn(mockAdapter, 'showTextDocument').mockResolvedValue(mockEditor);
        handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);

        await handler.navigateToRangeLink(parsed, 'Sans titre-1#L3');

        expect(mockAdapter.findOpenUntitledFile).toHaveBeenCalledWith('Sans titre-1');
        expect(mockShowWarningMessage).not.toHaveBeenCalled();
        expect(mockShowInformationMessage).toHaveBeenCalledWith('Navigated to Sans titre-1 @ 3');
      });
    });

    describe('when file exists on disk with untitled-like name', () => {
      it('should navigate to real file named "Untitled-1" without untitled fallback', async () => {
        const parsed: ParsedLink = {
          path: 'Untitled-1',
          quotedPath: 'Untitled-1',
          start: { line: 10 },
          end: { line: 10 },
          linkType: LinkType.Regular,
          selectionType: SelectionType.Normal,
        };
        const linkText = 'Untitled-1#L10';

        const mockUri = createMockUri('/workspace/Untitled-1');
        const mockDocument = createMockDocument({
          uri: mockUri,
          getText: createMockText('real file content'),
          lineAt: createMockLineAt('real file content'),
        });
        const mockEditor = createMockEditor({ document: mockDocument });

        const mockShowWarningMessage = jest.fn().mockResolvedValue(undefined);
        const mockShowInformationMessage = jest.fn().mockResolvedValue(undefined);
        mockAdapter = createMockVscodeAdapter({
          windowOptions: {
            showWarningMessage: mockShowWarningMessage,
            showInformationMessage: mockShowInformationMessage,
          },
          workspaceOptions: { openTextDocument: jest.fn().mockResolvedValue(mockDocument) },
        });
        jest.spyOn(mockAdapter, 'resolveWorkspacePath').mockResolvedValue({ uri: mockUri, resolvedVia: PathFormat.WorkspaceRelative });
        jest.spyOn(mockAdapter, 'showTextDocument').mockResolvedValue(mockEditor);

        const mockVsStart = createMockPosition({ line: 9, character: 0 });
        const mockVsEnd = createMockPosition({ line: 9, character: 17 });
        const mockRange = createMockRange({ start: mockVsStart, end: mockVsEnd });
        jest.spyOn(mockAdapter, 'createPosition').mockReturnValueOnce(mockVsStart).mockReturnValueOnce(mockVsEnd);
        jest.spyOn(mockAdapter, 'createRange').mockReturnValue(mockRange);

        handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);

        await handler.navigateToRangeLink(parsed, linkText);

        expect(mockShowWarningMessage).not.toHaveBeenCalled();
        expect(mockShowInformationMessage).toHaveBeenCalledWith('Navigated to Untitled-1 @ 10');

        expect(mockEditor.revealRange).toHaveBeenCalledTimes(1);
        expect(mockEditor.revealRange).toHaveBeenCalledWith(mockRange, 2);
      });
    });

    describe('when file not on disk AND not open as untitled', () => {
      it('should show "file not found" warning for "src/missing.ts"', async () => {
        const parsed: ParsedLink = {
          path: 'src/missing.ts',
          quotedPath: 'src/missing.ts',
          start: { line: 10 },
          end: { line: 10 },
          linkType: LinkType.Regular,
          selectionType: SelectionType.Normal,
        };

        const mockShowWarningMessage = jest.fn().mockResolvedValue(undefined);
        mockAdapter = createMockVscodeAdapter({
          windowOptions: { showWarningMessage: mockShowWarningMessage },
          workspaceOptions: { openTextDocument: jest.fn().mockResolvedValue(undefined) },
        });
        jest.spyOn(mockAdapter, 'resolveWorkspacePath').mockResolvedValue(undefined);
        jest.spyOn(mockAdapter, 'findOpenUntitledFile').mockReturnValue(undefined);
        handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);

        await handler.navigateToRangeLink(parsed, 'src/missing.ts#L10');

        expect(mockAdapter.findOpenUntitledFile).toHaveBeenCalledWith('src/missing.ts');
        expect(mockShowWarningMessage).toHaveBeenCalledTimes(1);
        expect(mockShowWarningMessage).toHaveBeenCalledWith('Cannot find file: src/missing.ts');
      });

      it('should show "file not found" warning for absolute path "/tmp/missing.ts"', async () => {
        const parsed: ParsedLink = {
          path: '/tmp/missing.ts',
          quotedPath: '/tmp/missing.ts',
          start: { line: 1 },
          end: { line: 1 },
          linkType: LinkType.Regular,
          selectionType: SelectionType.Normal,
        };

        const mockShowWarningMessage = jest.fn().mockResolvedValue(undefined);
        mockAdapter = createMockVscodeAdapter({
          windowOptions: { showWarningMessage: mockShowWarningMessage },
          workspaceOptions: { openTextDocument: jest.fn().mockResolvedValue(undefined) },
        });
        jest.spyOn(mockAdapter, 'resolveWorkspacePath').mockResolvedValue(undefined);
        jest.spyOn(mockAdapter, 'findOpenUntitledFile').mockReturnValue(undefined);
        handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);

        await handler.navigateToRangeLink(parsed, '/tmp/missing.ts#L1');

        expect(mockShowWarningMessage).toHaveBeenCalledWith('Cannot find file: /tmp/missing.ts');
      });

      it('should show "file not found" for non-English untitled name not currently open', async () => {
        const parsed: ParsedLink = {
          path: 'Sans titre-1',
          quotedPath: 'Sans titre-1',
          start: { line: 1 },
          end: { line: 1 },
          linkType: LinkType.Regular,
          selectionType: SelectionType.Normal,
        };

        const mockShowWarningMessage = jest.fn().mockResolvedValue(undefined);
        mockAdapter = createMockVscodeAdapter({
          windowOptions: { showWarningMessage: mockShowWarningMessage },
          workspaceOptions: { openTextDocument: jest.fn().mockResolvedValue(undefined) },
        });
        jest.spyOn(mockAdapter, 'resolveWorkspacePath').mockResolvedValue(undefined);
        jest.spyOn(mockAdapter, 'findOpenUntitledFile').mockReturnValue(undefined);
        handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);

        await handler.navigateToRangeLink(parsed, 'Sans titre-1#L1');

        expect(mockAdapter.findOpenUntitledFile).toHaveBeenCalledWith('Sans titre-1');
        expect(mockShowWarningMessage).toHaveBeenCalledWith('Cannot find file: Sans titre-1');
      });

      it('should show "file not found" for "Untitled-3" not currently open', async () => {
        const parsed: ParsedLink = {
          path: 'Untitled-3',
          quotedPath: 'Untitled-3',
          start: { line: 1 },
          end: { line: 1 },
          linkType: LinkType.Regular,
          selectionType: SelectionType.Normal,
        };

        const mockShowWarningMessage = jest.fn().mockResolvedValue(undefined);
        mockAdapter = createMockVscodeAdapter({
          windowOptions: { showWarningMessage: mockShowWarningMessage },
          workspaceOptions: { openTextDocument: jest.fn().mockResolvedValue(undefined) },
        });
        jest.spyOn(mockAdapter, 'resolveWorkspacePath').mockResolvedValue(undefined);
        jest.spyOn(mockAdapter, 'findOpenUntitledFile').mockReturnValue(undefined);
        handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);

        await handler.navigateToRangeLink(parsed, 'Untitled-3#L1');

        expect(mockAdapter.findOpenUntitledFile).toHaveBeenCalledWith('Untitled-3');
        expect(mockShowWarningMessage).toHaveBeenCalledWith('Cannot find file: Untitled-3');
      });
    });
  });

  describe('parseLink and Error Handling', () => {
    describe('parseLink', () => {
      it('should parse valid link and return success result', () => {
        const result = handler.parseLink('file.ts#L10');

        expect(result).toBeSuccessWith((value) => {
          expect(value.path).toBe('file.ts');
          expect(value.start.line).toBe(10);
          expect(value.end.line).toBe(10);
        });
      });

      it('should return error for invalid link', () => {
        const result = handler.parseLink('invalid');

        expect(result).toHaveDetailedError('PARSE_NO_HASH_SEPARATOR', {
          message: 'Link must contain # separator',
          functionName: 'parseLink',
          details: { hash: '#' },
        });
      });
    });

    describe('Error Handling', () => {
      it('should re-throw showTextDocument errors and show error message', async () => {
        const parsed: ParsedLink = {
          path: 'file.ts',
          quotedPath: 'file.ts',
          start: { line: 10 },
          end: { line: 10 },
          linkType: LinkType.Regular,
          selectionType: SelectionType.Normal,
        };
        const linkText = 'file.ts#L10';

        const mockUri = createMockUri('/test/file.ts');
        const showTextDocumentError = new Error('Failed to open document');

        const mockShowErrorMessage = jest.fn().mockResolvedValue(undefined);
        mockAdapter = createMockVscodeAdapter({
          windowOptions: { showErrorMessage: mockShowErrorMessage },
          workspaceOptions: { openTextDocument: jest.fn().mockResolvedValue(undefined) },
        });
        jest.spyOn(mockAdapter, 'resolveWorkspacePath').mockResolvedValue({ uri: mockUri, resolvedVia: PathFormat.WorkspaceRelative });
        jest.spyOn(mockAdapter, 'showTextDocument').mockRejectedValue(showTextDocumentError);
        handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);

        // Should re-throw the exact same error object (reference equality)
        await expect(handler.navigateToRangeLink(parsed, linkText)).rejects.toBe(showTextDocumentError);

        // Should log error
        expect(mockLogger.error).toHaveBeenCalledWith(
          {
            fn: 'RangeLinkNavigationHandler.navigateToRangeLink',
            linkText: 'file.ts#L10',
            error: showTextDocumentError,
          },
          'Navigation failed',
        );

        // Should show error message to user
        expect(mockShowErrorMessage).toHaveBeenCalledWith('Failed to navigate to file.ts: Failed to open document');
      });

      it('should re-throw non-Error exceptions and show error message', async () => {
        const parsed: ParsedLink = {
          path: 'file.ts',
          quotedPath: 'file.ts',
          start: { line: 10 },
          end: { line: 10 },
          linkType: LinkType.Regular,
          selectionType: SelectionType.Normal,
        };

        const mockUri = createMockUri('/test/file.ts');
        const nonErrorException = 'string error';

        const mockShowErrorMessage = jest.fn().mockResolvedValue(undefined);
        mockAdapter = createMockVscodeAdapter({
          windowOptions: { showErrorMessage: mockShowErrorMessage },
          workspaceOptions: { openTextDocument: jest.fn().mockResolvedValue(undefined) },
        });
        jest.spyOn(mockAdapter, 'resolveWorkspacePath').mockResolvedValue({ uri: mockUri, resolvedVia: PathFormat.WorkspaceRelative });
        jest.spyOn(mockAdapter, 'showTextDocument').mockRejectedValue(nonErrorException);
        handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);

        // Should re-throw the exact same exception value (reference equality)
        await expect(handler.navigateToRangeLink(parsed, 'file.ts#L10')).rejects.toBe(nonErrorException);

        // Should handle non-Error exception and show error message
        expect(mockShowErrorMessage).toHaveBeenCalledWith('Failed to navigate to file.ts: string error');
      });
    });
  });

  describe('Clamping Detection Logging', () => {
    beforeEach(() => {
      mockDocument = createMockDocument({
        getText: createMockText('short file'),
        uri: createMockUri('/test/file.ts'),
        lineCount: 10,
        lineAt: createMockLineAt('short file'),
      });

      mockEditor = createMockEditor({
        document: mockDocument,
      });

      mockAdapter = createMockVscodeAdapter({
        windowOptions: createWindowOptionsForEditor(mockEditor),
        workspaceOptions: {
          openTextDocument: jest.fn().mockImplementation((uri: unknown) => Promise.resolve({ uri })),
        },
      });
      jest.spyOn(mockAdapter, 'resolveWorkspacePath').mockResolvedValue({
        uri: createMockUri('/test/file.ts'),
        resolvedVia: PathFormat.WorkspaceRelative,
      });

      handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);
    });

    it('should log warning and show warning toast when line is clamped', async () => {
      const showWarningMessageSpy = jest.spyOn(mockAdapter, 'showWarningMessage');
      const showInformationMessageSpy = jest.spyOn(mockAdapter, 'showInformationMessage');

      const parsed: ParsedLink = {
        path: 'file.ts',
        quotedPath: 'file.ts',
        start: { line: 50 },
        end: { line: 50 },
        linkType: LinkType.Regular,
        selectionType: SelectionType.Normal,
      };

      await handler.navigateToRangeLink(parsed, 'file.ts#L50');

      expect(mockLogger.warn).toHaveBeenCalledWith(
        {
          fn: 'RangeLinkNavigationHandler.navigateToRangeLink',
          linkText: 'file.ts#L50',
          requestedStart: { line: 50, character: undefined },
          actualStart: { line: 10, character: 1 },
          startClamping: { line: true, character: false },
          requestedEnd: { line: 50, character: undefined },
          actualEnd: { line: 10, character: 1 },
          endClamping: { line: true, character: false },
        },
        'Position clamped to document bounds',
      );

      expect(showWarningMessageSpy).toHaveBeenCalledWith('Navigated to file.ts @ 50 (clamped: line exceeded file length)');
      expect(showInformationMessageSpy).not.toHaveBeenCalled();
    });

    it('should log warning and show warning toast when character is clamped', async () => {
      mockDocument.lineAt = createMockLineAt('short');
      const showWarningMessageSpy = jest.spyOn(mockAdapter, 'showWarningMessage');
      const showInformationMessageSpy = jest.spyOn(mockAdapter, 'showInformationMessage');

      const parsed: ParsedLink = {
        path: 'file.ts',
        quotedPath: 'file.ts',
        start: { line: 1, character: 100 },
        end: { line: 1, character: 100 },
        linkType: LinkType.Regular,
        selectionType: SelectionType.Normal,
      };

      await handler.navigateToRangeLink(parsed, 'file.ts#L1C100');

      expect(mockLogger.warn).toHaveBeenCalledWith(
        {
          fn: 'RangeLinkNavigationHandler.navigateToRangeLink',
          linkText: 'file.ts#L1C100',
          requestedStart: { line: 1, character: 100 },
          actualStart: { line: 1, character: 6 },
          startClamping: { line: false, character: true },
          requestedEnd: { line: 1, character: 100 },
          actualEnd: { line: 1, character: 6 },
          endClamping: { line: false, character: true },
        },
        'Position clamped to document bounds',
      );

      expect(showWarningMessageSpy).toHaveBeenCalledWith('Navigated to file.ts @ 1:100 (clamped: column exceeded line length)');
      expect(showInformationMessageSpy).not.toHaveBeenCalled();
    });

    it('should show info toast when position is within bounds', async () => {
      const showWarningMessageSpy = jest.spyOn(mockAdapter, 'showWarningMessage');
      const showInformationMessageSpy = jest.spyOn(mockAdapter, 'showInformationMessage');

      const parsed: ParsedLink = {
        path: 'file.ts',
        quotedPath: 'file.ts',
        start: { line: 5, character: 3 },
        end: { line: 5, character: 8 },
        linkType: LinkType.Regular,
        selectionType: SelectionType.Normal,
      };

      await handler.navigateToRangeLink(parsed, 'file.ts#L5C3-L5C8');

      expect(mockLogger.warn).not.toHaveBeenCalled();

      expect(showInformationMessageSpy).toHaveBeenCalledWith('Navigated to file.ts @ 5:3-5:8');
      expect(showWarningMessageSpy).not.toHaveBeenCalled();
    });
  });

  describe('Rectangular Selection Mode', () => {
    beforeEach(() => {
      mockDocument = createMockDocument({
        getText: createMockText('line content'),
        uri: createMockUri('/test/file.ts'),
        lineCount: 100,
        lineAt: createMockLineAt('line content'),
      });

      mockEditor = createMockEditor({
        document: mockDocument,
      });

      mockAdapter = createMockVscodeAdapter({
        windowOptions: createWindowOptionsForEditor(mockEditor),
        workspaceOptions: {
          openTextDocument: jest.fn().mockResolvedValue({ uri: mockDocument.uri }),
        },
      });
      jest.spyOn(mockAdapter, 'resolveWorkspacePath').mockResolvedValue({
        uri: createMockUri('/test/file.ts'),
        resolvedVia: PathFormat.WorkspaceRelative,
      });

      handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);
    });

    it('should create multi-cursor selections for rectangular mode', async () => {
      const parsed: ParsedLink = {
        path: 'file.ts',
        quotedPath: 'file.ts',
        start: { line: 10, character: 5 },
        end: { line: 12, character: 10 }, // 3 lines: 10, 11, 12
        linkType: LinkType.Regular,
        selectionType: SelectionType.Rectangular,
      };
      const linkText = 'file.ts##L10C5-L12C10';

      await handler.navigateToRangeLink(parsed, linkText);

      // Should log rectangular selection
      expect(mockLogger.info).toHaveBeenCalledWith(
        {
          fn: 'RangeLinkNavigationHandler.navigateToRangeLink',
          linkText: 'file.ts##L10C5-L12C10',
          lineCount: 3, // Lines 10, 11, 12
        },
        'Set rectangular selection (multi-cursor)',
      );

      // Should set editor.selections (not editor.selection)
      expect(mockEditor.selections).toBeDefined();
      expect(mockEditor.selections).toHaveLength(3);
    });

    it('should create selections for each line in rectangular range', async () => {
      const parsed: ParsedLink = {
        path: 'file.ts',
        quotedPath: 'file.ts',
        start: { line: 5, character: 1 },
        end: { line: 7, character: 8 }, // 3 lines
        linkType: LinkType.Regular,
        selectionType: SelectionType.Rectangular,
      };

      const createSelectionSpy = jest.spyOn(mockAdapter, 'createSelection');

      await handler.navigateToRangeLink(parsed, 'file.ts##L5C1-L7C8');

      // Should create 3 selections (one per line)
      expect(createSelectionSpy).toHaveBeenCalledTimes(3);

      // Line 5 (0-indexed: line 4)
      expect(createSelectionSpy).toHaveBeenCalledWith(
        { line: 4, character: 0 }, // Line 5, char 1 → 0-indexed
        { line: 4, character: 7 }, // Line 5, char 8 → 0-indexed
      );

      // Line 6 (0-indexed: line 5)
      expect(createSelectionSpy).toHaveBeenCalledWith({ line: 5, character: 0 }, { line: 5, character: 7 });

      // Line 7 (0-indexed: line 6)
      expect(createSelectionSpy).toHaveBeenCalledWith({ line: 6, character: 0 }, { line: 6, character: 7 });
    });
  });

  describe('Navigation Toast Settings', () => {
    beforeEach(() => {
      mockDocument = createMockDocument({
        getText: createMockText('line content'),
        uri: createMockUri('/test/file.ts'),
        lineCount: 100,
        lineAt: createMockLineAt('line content'),
      });
      mockEditor = createMockEditor({ document: mockDocument });
      mockAdapter = createMockVscodeAdapter({
        windowOptions: createWindowOptionsForEditor(mockEditor),
        workspaceOptions: {
          openTextDocument: jest.fn().mockResolvedValue({ uri: mockDocument.uri }),
        },
      });
    });

    it('should suppress info toast when showNavigatedToast is false', async () => {
      const navDoc = createMockDocument({
        getText: createMockText('line content'),
        uri: createMockUri('/workspace/recipes/baking/chicken pie.ts'),
        lineCount: 100,
        lineAt: createMockLineAt('line content'),
      });
      const navEditor = createMockEditor({ document: navDoc });
      mockAdapter = createMockVscodeAdapter({
        windowOptions: createWindowOptionsForEditor(navEditor),
        workspaceOptions: {
          openTextDocument: jest.fn().mockResolvedValue({ uri: navDoc.uri }),
        },
      });
      jest.spyOn(mockAdapter, 'resolveWorkspacePath').mockResolvedValue({ uri: navDoc.uri, resolvedVia: PathFormat.WorkspaceRelative });
      mockConfigReader = createMockConfigReader({
        getBoolean: jest.fn((key: string, defaultValue: boolean) => (key === 'navigation.showNavigatedToast' ? false : defaultValue)),
      });
      handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);

      const parsed: ParsedLink = {
        path: 'recipes/baking/chicken pie.ts',
        quotedPath: "'recipes/baking/chicken pie.ts'",
        start: { line: 3, character: 5 },
        end: { line: 42, character: 10 },
        linkType: LinkType.Regular,
        selectionType: SelectionType.Normal,
      };

      const showInfoSpy = jest.spyOn(mockAdapter, 'showInformationMessage');

      await handler.navigateToRangeLink(parsed, "'recipes/baking/chicken pie.ts'#L3C5-L42C10");

      expect(showInfoSpy).not.toHaveBeenCalled();
      expect(mockConfigReader.getBoolean).toHaveBeenCalledWith('navigation.showNavigatedToast', true);
      expect(mockLogger.debug).toHaveBeenCalledWith(
        {
          fn: 'RangeLinkNavigationHandler.navigateToRangeLink',
          linkText: "'recipes/baking/chicken pie.ts'#L3C5-L42C10",
          suppressedMessage: 'Navigated to recipes/baking/chicken pie.ts @ 3:5-42:10',
        },
        'Navigated toast suppressed by setting',
      );
    });

    it('should suppress clamping warning when showClampingWarning is false', async () => {
      const mockClampDoc = createMockDocument({
        getText: createMockText('short'),
        uri: createMockUri('/test/recipes/baking/chicken pie.ts'),
        lineCount: 5,
        lineAt: createMockLineAt('short'),
      });
      const mockClampEditor = createMockEditor({ document: mockClampDoc });
      mockAdapter = createMockVscodeAdapter({
        windowOptions: createWindowOptionsForEditor(mockClampEditor),
        workspaceOptions: {
          openTextDocument: jest.fn().mockResolvedValue({ uri: mockClampDoc.uri }),
        },
      });
      mockConfigReader = createMockConfigReader({
        getBoolean: jest.fn((key: string, defaultValue: boolean) => (key === 'navigation.showClampingWarning' ? false : defaultValue)),
      });
      handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);

      const parsed: ParsedLink = {
        path: 'recipes/baking/chicken pie.ts',
        quotedPath: "'recipes/baking/chicken pie.ts'",
        start: { line: 50 },
        end: { line: 50 },
        linkType: LinkType.Regular,
        selectionType: SelectionType.Normal,
      };

      const showWarnSpy = jest.spyOn(mockAdapter, 'showWarningMessage');

      await handler.navigateToRangeLink(parsed, "'recipes/baking/chicken pie.ts'#L50");

      expect(showWarnSpy).not.toHaveBeenCalled();
      expect(mockConfigReader.getBoolean).toHaveBeenCalledWith('navigation.showClampingWarning', true);
      expect(mockLogger.debug).toHaveBeenCalledWith(
        {
          fn: 'RangeLinkNavigationHandler.navigateToRangeLink',
          linkText: "'recipes/baking/chicken pie.ts'#L50",
          suppressedMessage: 'Navigated to recipes/baking/chicken pie.ts @ 50 (clamped: line exceeded file length)',
        },
        'Clamping warning suppressed by setting',
      );
    });

    it('should show both toasts when settings default to true', async () => {
      const navDoc = createMockDocument({
        getText: createMockText('line content'),
        uri: createMockUri('/workspace/recipes/baking/chicken pie.ts'),
        lineCount: 100,
        lineAt: createMockLineAt('line content'),
      });
      const navEditor = createMockEditor({ document: navDoc });
      mockAdapter = createMockVscodeAdapter({
        windowOptions: createWindowOptionsForEditor(navEditor),
        workspaceOptions: {
          openTextDocument: jest.fn().mockResolvedValue({ uri: navDoc.uri }),
        },
      });
      jest.spyOn(mockAdapter, 'resolveWorkspacePath').mockResolvedValue({ uri: navDoc.uri, resolvedVia: PathFormat.WorkspaceRelative });
      handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);

      const parsed: ParsedLink = {
        path: 'recipes/baking/chicken pie.ts',
        quotedPath: "'recipes/baking/chicken pie.ts'",
        start: { line: 3, character: 5 },
        end: { line: 42, character: 10 },
        linkType: LinkType.Regular,
        selectionType: SelectionType.Normal,
      };

      const showInfoSpy = jest.spyOn(mockAdapter, 'showInformationMessage');

      await handler.navigateToRangeLink(parsed, "'recipes/baking/chicken pie.ts'#L3C5-L42C10");

      expect(showInfoSpy).toHaveBeenCalledWith('Navigated to recipes/baking/chicken pie.ts @ 3:5-42:10');
      expect(mockConfigReader.getBoolean).toHaveBeenCalledWith('navigation.showNavigatedToast', true);
    });
  });

  describe('parseTextFragment', () => {
    it('should parse a valid text fragment link', () => {
      const result = handler.parseTextFragment('src/file.ts:~:text=function');

      expect(result).toBeSuccessWith((value: ParsedTextFragment) => {
        expect(value).toStrictEqual({ path: 'src/file.ts', directive: { start: 'function' } });
      });
    });

    it('should return an error when the text fragment separator is missing', () => {
      const result = handler.parseTextFragment('not-a-fragment-link');

      expect(result).toHaveDetailedError('PARSE_TEXT_FRAGMENT_NO_SEPARATOR', {
        message: 'Link must contain :~:text= separator',
        functionName: 'parseTextFragment',
      });
    });
  });

  describe('navigateToTextFragmentLink', () => {
    const setUpAdapterFor = (docText: string): { doc: ReturnType<typeof createMockDocument>; editor: ReturnType<typeof createMockEditor> } => {
      const doc = createMockDocument({
        getText: createMockText(docText),
        uri: createMockUri('/test/file.ts'),
        positionAt: createPositionAtForText(docText),
      });
      const editor = createMockEditor({ document: doc });
      mockAdapter = createMockVscodeAdapter({
        windowOptions: createWindowOptionsForEditor(editor),
      });
      return { doc, editor };
    };

    it('selects and reveals the exact raw range for a single match in an LF document', async () => {
      const { doc, editor } = setUpAdapterFor('ab\ncd');
      const resolveSpy = jest.spyOn(mockAdapter, 'resolveWorkspacePath').mockResolvedValue({
        uri: createMockUri('/test/file.ts'),
        resolvedVia: PathFormat.WorkspaceRelative,
      });
      const showWarnSpy = jest.spyOn(mockAdapter, 'showWarningMessage');
      const showInfoSpy = jest.spyOn(mockAdapter, 'showInformationMessage');
      const createSelectionSpy = jest.spyOn(mockAdapter, 'createSelection');
      const vsStart = createMockPosition({ line: 1, character: 0 });
      const vsEnd = createMockPosition({ line: 1, character: 2 });
      const mockRange = createMockRange({ start: vsStart, end: vsEnd });
      const createRangeSpy = jest.spyOn(mockAdapter, 'createRange').mockReturnValue(mockRange);
      handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);

      const parsed: ParsedTextFragment = { path: 'file.ts', directive: { start: 'cd' } };

      await handler.navigateToTextFragmentLink(parsed, 'file.ts:~:text=cd');

      expect(resolveSpy).toHaveBeenCalledWith('file.ts');
      expect(doc.positionAt).toHaveBeenNthCalledWith(1, 3);
      expect(doc.positionAt).toHaveBeenNthCalledWith(2, 5);
      expect(createSelectionSpy).toHaveBeenCalledTimes(1);
      expect(createSelectionSpy).toHaveBeenCalledWith(vsStart, vsEnd);
      expect(createRangeSpy).toHaveBeenCalledTimes(1);
      expect(createRangeSpy).toHaveBeenCalledWith(vsStart, vsEnd);
      expect(editor.revealRange).toHaveBeenCalledTimes(1);
      expect(editor.revealRange).toHaveBeenCalledWith(mockRange, 2);
      expect(showWarnSpy).not.toHaveBeenCalled();
      expect(showInfoSpy).toHaveBeenCalledWith('Navigated to file.ts');
      expect(mockLogger.info).toHaveBeenCalledWith(
        { fn: 'RangeLinkNavigationHandler.navigateToTextFragmentLink', linkText: 'file.ts:~:text=cd', path: 'file.ts' },
        'Navigating to text fragment link',
      );
      expect(mockLogger.debug).toHaveBeenCalledWith(
        {
          fn: 'RangeLinkNavigationHandler.navigateToTextFragmentLink',
          linkText: 'file.ts:~:text=cd',
          path: 'file.ts',
          resolvedVia: 'workspace-relative',
        },
        'Path resolved',
      );
      expect(mockLogger.info).toHaveBeenCalledWith(
        {
          fn: 'RangeLinkNavigationHandler.navigateToTextFragmentLink',
          linkText: 'file.ts:~:text=cd',
          match: { start: 3, end: 5 },
          path: 'file.ts',
        },
        'Text fragment navigation completed',
      );
    });

    it('maps matcher offsets to the correct raw range in a CRLF document', async () => {
      const { doc, editor } = setUpAdapterFor('ab\r\ncd');
      const resolveSpy = jest.spyOn(mockAdapter, 'resolveWorkspacePath').mockResolvedValue({
        uri: createMockUri('/test/file.ts'),
        resolvedVia: PathFormat.WorkspaceRelative,
      });
      const showInfoSpy = jest.spyOn(mockAdapter, 'showInformationMessage');
      const createSelectionSpy = jest.spyOn(mockAdapter, 'createSelection');
      const vsStart = createMockPosition({ line: 1, character: 0 });
      const vsEnd = createMockPosition({ line: 1, character: 2 });
      const mockRange = createMockRange({ start: vsStart, end: vsEnd });
      const createRangeSpy = jest.spyOn(mockAdapter, 'createRange').mockReturnValue(mockRange);
      handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);

      const parsed: ParsedTextFragment = { path: 'file.ts', directive: { start: 'cd' } };

      await handler.navigateToTextFragmentLink(parsed, 'file.ts:~:text=cd');

      expect(resolveSpy).toHaveBeenCalledWith('file.ts');
      expect(doc.positionAt).toHaveBeenNthCalledWith(1, 4);
      expect(doc.positionAt).toHaveBeenNthCalledWith(2, 6);
      expect(createSelectionSpy).toHaveBeenCalledWith(vsStart, vsEnd);
      expect(createRangeSpy).toHaveBeenCalledWith(vsStart, vsEnd);
      expect(editor.revealRange).toHaveBeenCalledWith(mockRange, 2);
      expect(showInfoSpy).toHaveBeenCalledWith('Navigated to file.ts');
    });

    it('shows a not-found warning without selecting when the text is absent', async () => {
      const { editor } = setUpAdapterFor('ab\ncd');
      jest.spyOn(mockAdapter, 'resolveWorkspacePath').mockResolvedValue({
        uri: createMockUri('/test/file.ts'),
        resolvedVia: PathFormat.WorkspaceRelative,
      });
      const showWarnSpy = jest.spyOn(mockAdapter, 'showWarningMessage');
      const showInfoSpy = jest.spyOn(mockAdapter, 'showInformationMessage');
      const createSelectionSpy = jest.spyOn(mockAdapter, 'createSelection');
      handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);

      const parsed: ParsedTextFragment = { path: 'file.ts', directive: { start: 'zz' } };

      await handler.navigateToTextFragmentLink(parsed, 'file.ts:~:text=zz');

      expect(showWarnSpy).toHaveBeenCalledTimes(1);
      expect(showWarnSpy).toHaveBeenCalledWith('Text "zz" not found in file.ts');
      expect(showInfoSpy).not.toHaveBeenCalled();
      expect(createSelectionSpy).not.toHaveBeenCalled();
      expect(editor.revealRange).not.toHaveBeenCalled();
      expect(mockLogger.warn).toHaveBeenCalledWith(
        { fn: 'RangeLinkNavigationHandler.navigateToTextFragmentLink', linkText: 'file.ts:~:text=zz', text: 'zz' },
        'Text fragment not found in document',
      );
    });

    it('shows an ambiguous warning without selecting when the text matches multiple times', async () => {
      const { editor } = setUpAdapterFor('cd\ncd');
      jest.spyOn(mockAdapter, 'resolveWorkspacePath').mockResolvedValue({
        uri: createMockUri('/test/file.ts'),
        resolvedVia: PathFormat.WorkspaceRelative,
      });
      const showWarnSpy = jest.spyOn(mockAdapter, 'showWarningMessage');
      const createSelectionSpy = jest.spyOn(mockAdapter, 'createSelection');
      handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);

      const parsed: ParsedTextFragment = { path: 'file.ts', directive: { start: 'cd' } };

      await handler.navigateToTextFragmentLink(parsed, 'file.ts:~:text=cd');

      expect(showWarnSpy).toHaveBeenCalledTimes(1);
      expect(showWarnSpy).toHaveBeenCalledWith('Text "cd" appears 2 times in file.ts');
      expect(createSelectionSpy).not.toHaveBeenCalled();
      expect(editor.revealRange).not.toHaveBeenCalled();
      expect(mockLogger.warn).toHaveBeenCalledWith(
        { fn: 'RangeLinkNavigationHandler.navigateToTextFragmentLink', linkText: 'file.ts:~:text=cd', text: 'cd', count: 2 },
        'Text fragment is ambiguous in document',
      );
    });

    it('shows a too-many warning when the text exceeds the candidate maximum', async () => {
      const { editor } = setUpAdapterFor('cd\n'.repeat(11));
      jest.spyOn(mockAdapter, 'resolveWorkspacePath').mockResolvedValue({
        uri: createMockUri('/test/file.ts'),
        resolvedVia: PathFormat.WorkspaceRelative,
      });
      const showWarnSpy = jest.spyOn(mockAdapter, 'showWarningMessage');
      const createSelectionSpy = jest.spyOn(mockAdapter, 'createSelection');
      handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);

      const parsed: ParsedTextFragment = { path: 'file.ts', directive: { start: 'cd' } };

      await handler.navigateToTextFragmentLink(parsed, 'file.ts:~:text=cd');

      expect(showWarnSpy).toHaveBeenCalledTimes(1);
      expect(showWarnSpy).toHaveBeenCalledWith('Text "cd" appears more than 10 times in file.ts');
      expect(createSelectionSpy).not.toHaveBeenCalled();
      expect(editor.revealRange).not.toHaveBeenCalled();
      expect(mockLogger.warn).toHaveBeenCalledWith(
        { fn: 'RangeLinkNavigationHandler.navigateToTextFragmentLink', linkText: 'file.ts:~:text=cd', text: 'cd', maximum: 10 },
        'Text fragment matches more than the candidate maximum',
      );
    });

    it('shows a file-not-found warning and returns when the path cannot be resolved', async () => {
      mockAdapter = createMockVscodeAdapter();
      const resolveSpy = jest.spyOn(mockAdapter, 'resolveWorkspacePath').mockResolvedValue(undefined);
      const showWarnSpy = jest.spyOn(mockAdapter, 'showWarningMessage');
      const showTextDocumentSpy = jest.spyOn(mockAdapter, 'showTextDocument');
      handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);

      const parsed: ParsedTextFragment = { path: 'file.ts', directive: { start: 'cd' } };

      await handler.navigateToTextFragmentLink(parsed, 'file.ts:~:text=cd');

      expect(resolveSpy).toHaveBeenCalledWith('file.ts');
      expect(showTextDocumentSpy).not.toHaveBeenCalled();
      expect(showWarnSpy).toHaveBeenCalledTimes(1);
      expect(showWarnSpy).toHaveBeenCalledWith('Cannot find file: file.ts');
      expect(mockLogger.warn).toHaveBeenCalledWith(
        { fn: 'RangeLinkNavigationHandler.navigateToTextFragmentLink', linkText: 'file.ts:~:text=cd', path: 'file.ts' },
        'Failed to resolve workspace path',
      );
    });

    it('navigates via the picked candidate when resolution returns filename candidates', async () => {
      const candidate1 = createMockUri('/workspace/index.ts');
      const candidate2 = createMockUri('/workspace/src/index.ts');
      const { editor } = setUpAdapterFor('ab\ncd');
      const resolveSpy = jest.spyOn(mockAdapter, 'resolveWorkspacePath').mockResolvedValue({ candidates: [candidate1, candidate2] });
      const showTextDocumentSpy = jest.spyOn(mockAdapter, 'showTextDocument');
      (pickFilenameCandidate as jest.Mock).mockResolvedValue(candidate2);
      handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);

      const parsed: ParsedTextFragment = { path: 'index.ts', directive: { start: 'cd' } };

      await handler.navigateToTextFragmentLink(parsed, 'index.ts:~:text=cd');

      expect(resolveSpy).toHaveBeenCalledWith('index.ts');
      expect(pickFilenameCandidate).toHaveBeenCalledWith(mockAdapter, [candidate1, candidate2], mockLogger);
      expect(showTextDocumentSpy).toHaveBeenCalledWith(candidate2);
      expect(editor.revealRange).toHaveBeenCalledTimes(1);
    });

    it('re-throws showTextDocument errors after showing an error message', async () => {
      const showTextDocumentError = new Error('Failed to open document');
      const mockShowErrorMessage = jest.fn().mockResolvedValue(undefined);
      mockAdapter = createMockVscodeAdapter({
        windowOptions: { showErrorMessage: mockShowErrorMessage },
      });
      jest.spyOn(mockAdapter, 'resolveWorkspacePath').mockResolvedValue({
        uri: createMockUri('/test/file.ts'),
        resolvedVia: PathFormat.WorkspaceRelative,
      });
      jest.spyOn(mockAdapter, 'showTextDocument').mockRejectedValue(showTextDocumentError);
      handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);

      const parsed: ParsedTextFragment = { path: 'file.ts', directive: { start: 'cd' } };

      await expect(handler.navigateToTextFragmentLink(parsed, 'file.ts:~:text=cd')).rejects.toBe(showTextDocumentError);

      expect(mockShowErrorMessage).toHaveBeenCalledWith('Failed to navigate to file.ts: Failed to open document');
      expect(mockLogger.error).toHaveBeenCalledWith(
        { fn: 'RangeLinkNavigationHandler.navigateToTextFragmentLink', linkText: 'file.ts:~:text=cd', error: showTextDocumentError },
        'Navigation failed',
      );
    });

    it('suppresses the success toast when showNavigatedToast is false', async () => {
      setUpAdapterFor('ab\ncd');
      jest.spyOn(mockAdapter, 'resolveWorkspacePath').mockResolvedValue({
        uri: createMockUri('/test/file.ts'),
        resolvedVia: PathFormat.WorkspaceRelative,
      });
      const showInfoSpy = jest.spyOn(mockAdapter, 'showInformationMessage');
      mockConfigReader = createMockConfigReader({
        getBoolean: jest.fn((key: string, defaultValue: boolean) => (key === 'navigation.showNavigatedToast' ? false : defaultValue)),
      });
      handler = new RangeLinkNavigationHandler(GET_DELIMITERS, mockAdapter, mockConfigReader, mockLogger);

      const parsed: ParsedTextFragment = { path: 'file.ts', directive: { start: 'cd' } };

      await handler.navigateToTextFragmentLink(parsed, 'file.ts:~:text=cd');

      expect(showInfoSpy).not.toHaveBeenCalled();
      expect(mockLogger.debug).toHaveBeenCalledWith(
        {
          fn: 'RangeLinkNavigationHandler.navigateToTextFragmentLink',
          linkText: 'file.ts:~:text=cd',
          suppressedMessage: 'Navigated to file.ts',
        },
        'Navigated toast suppressed by setting',
      );
    });
  });
});
