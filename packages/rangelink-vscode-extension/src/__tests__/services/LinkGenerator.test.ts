import { RangeLinkExtensionError, RangeLinkExtensionErrorCodes } from '../../errors';
import * as handleDirtyBufferWarningModule from '../../services/handleDirtyBufferWarning';
import { LinkGenerator } from '../../services/LinkGenerator';
import { DirtyBufferWarningResult } from '../../types';
import {
  captureSendStrategies,
  createMockConfigReader,
  createMockDestinationManager,
  createMockDocument,
  createMockEditor,
  createMockFormattedLink,
  createMockPasteDestinationForSendRouter,
  createMockSelection,
  createMockUri,
  createMockVscodeAdapter,
  spyOnFormatMessage,
  spyOnGenerateLinkFromSelections,
  spyOnGenerateTextFragmentLink,
  type VscodeAdapterWithTestHooks,
} from '../helpers';

import { DetailedResult } from '@couimet/detailed-result';
import { createMockLogger } from '@couimet/logger-contract-testing';
import { type DelimiterConfig, type DelimiterConfigGetter } from 'rangelink-core-ts';

const DELIMITERS: DelimiterConfig = { line: 'L', position: 'C', hash: '#', range: '-' };
const getDelimiters: DelimiterConfigGetter = () => DELIMITERS;

const TEXT_FRAGMENT_LINK = 'src/file.ts:~:text=hello%20world';
const PADDED_TEXT_FRAGMENT_LINK = ` ${TEXT_FRAGMENT_LINK} `;

const createValidatedResult = (overrides: { isDirty?: boolean } = {}) => {
  const mockDoc = createMockDocument({
    uri: createMockUri('/workspace/src/file.ts'),
    isDirty: overrides.isDirty ?? false,
  });
  const sel = createMockSelection({ isEmpty: false });
  const mockEditor = createMockEditor({ document: mockDoc, selections: [sel] });
  return {
    mockDoc,
    mockEditor,
    validated: { editor: mockEditor, selections: [sel] },
  };
};

describe('LinkGenerator', () => {
  let generator: LinkGenerator;
  let mockAdapter: VscodeAdapterWithTestHooks;
  let mockDestinationManager: ReturnType<typeof createMockDestinationManager>;
  let mockConfigReader: ReturnType<typeof createMockConfigReader>;
  let mockLogger: ReturnType<typeof createMockLogger>;
  let mockShowErrorMessage: jest.Mock;
  let formatMessageSpy: jest.SpyInstance;
  let mockSendRouter: {
    resolveDestination: jest.Mock;
    sendToDestination: jest.Mock;
  };
  let mockFeedbackProvider: {
    provideCopyFeedback: jest.Mock;
    provideSendFeedback: jest.Mock;
    showError: jest.Mock;
  };
  let mockSelectionValidator: {
    validateSelectionsAndShowError: jest.Mock;
    mapSelectionsForLogging: jest.Mock;
  };
  let mockGenLink: jest.SpyInstance;
  let mockGenerateTextFragmentLink: jest.SpyInstance;

  beforeEach(() => {
    mockLogger = createMockLogger();
    mockConfigReader = createMockConfigReader();
    mockShowErrorMessage = jest.fn().mockResolvedValue(undefined);
    mockAdapter = createMockVscodeAdapter({
      windowOptions: { showErrorMessage: mockShowErrorMessage },
    });
    mockDestinationManager = createMockDestinationManager();
    mockSendRouter = {
      resolveDestination: jest.fn(),
      sendToDestination: jest.fn(),
    };
    mockFeedbackProvider = {
      provideCopyFeedback: jest.fn(),
      provideSendFeedback: jest.fn(),
      showError: jest.fn(),
    };
    mockSelectionValidator = {
      validateSelectionsAndShowError: jest.fn(),
      mapSelectionsForLogging: jest.fn((selections) =>
        selections.map((s: any, i: number) => ({
          index: i,
          start: { line: s.start?.line, char: s.start?.character },
          end: { line: s.end?.line, char: s.end?.character },
          isEmpty: s.isEmpty,
        })),
      ),
    };
    generator = new LinkGenerator(
      getDelimiters,
      mockAdapter,
      mockDestinationManager,
      mockConfigReader,
      mockSendRouter as any,
      mockSelectionValidator as any,
      mockFeedbackProvider as any,
      mockLogger,
    );
    formatMessageSpy = spyOnFormatMessage();
    mockGenLink = spyOnGenerateLinkFromSelections();
    mockGenerateTextFragmentLink = spyOnGenerateTextFragmentLink();
  });

  describe('createLink', () => {
    it('generates Regular link and sends to destination when bound', async () => {
      const { mockDoc, validated } = createValidatedResult();
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue(validated);
      jest.spyOn(mockAdapter, 'getActiveTextEditorUri').mockReturnValue(mockDoc.uri);
      const link = createMockFormattedLink('src/file.ts#L1');
      mockGenLink.mockReturnValue(DetailedResult.success(link));
      mockSendRouter.resolveDestination.mockResolvedValue({
        canProceed: true,
        bindPerformed: false,
      });

      await generator.createLink();

      const expectedViewColumn = mockAdapter.getActiveEditorViewColumn();
      expect(mockSendRouter.sendToDestination).toHaveBeenCalledTimes(1);
      expect(mockSendRouter.sendToDestination).toHaveBeenCalledWith(
        {
          control: {
            contentType: 'Link',
          },
          content: {
            clipboard: 'src/file.ts#L1',
            send: { ...link, link: ' src/file.ts#L1 ' },
            sourceUri: mockDoc.uri,
            sourceViewColumn: expectedViewColumn,
          },
          strategies: {
            sendFn: expect.any(Function) as unknown,
            isEligibleFn: expect.any(Function) as unknown,
          },
          contentNameCode: 'CONTENT_NAME_RANGELINK',
          fnName: 'deliverFormattedLink',
          selfPastePolicy: 'block-on-uri',
          writeClipboardOnSelfPasteBlock: true,
        },
        undefined,
      );
    });

    it('aborts when generateLinkFromSelection returns undefined', async () => {
      const { mockDoc, validated } = createValidatedResult();
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue(validated);
      jest.spyOn(mockAdapter, 'getActiveTextEditorUri').mockReturnValue(mockDoc.uri);
      mockGenLink.mockReturnValue(DetailedResult.failure(new Error('generation failed')));

      await generator.createLink();

      expect(mockSendRouter.resolveDestination).not.toHaveBeenCalled();
      expect(mockLogger.debug).toHaveBeenCalledWith(
        { fn: 'LinkGenerator.createContentCore', contentNameCode: 'CONTENT_NAME_RANGELINK' },
        'generateLinkFromSelection returned undefined, aborting',
      );
    });

    it('aborts when active editor URI unavailable after link generation', async () => {
      const { mockDoc, validated } = createValidatedResult();
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue(validated);
      jest.spyOn(mockAdapter, 'getActiveTextEditorUri').mockReturnValue(mockDoc.uri);
      mockGenLink.mockReturnValue(DetailedResult.success(createMockFormattedLink('src/file.ts#L1')));
      jest.spyOn(mockAdapter, 'getActiveTextEditorUri').mockReturnValue(undefined);

      await generator.createLink();

      expect(mockSendRouter.resolveDestination).not.toHaveBeenCalled();
      expect(mockLogger.debug).toHaveBeenCalledWith(
        { fn: 'LinkGenerator.createContentCore', contentNameCode: 'CONTENT_NAME_RANGELINK' },
        'Active editor URI unavailable, aborting',
      );
    });

    it('aborts when picker is cancelled', async () => {
      const { mockDoc, validated } = createValidatedResult();
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue(validated);
      jest.spyOn(mockAdapter, 'getActiveTextEditorUri').mockReturnValue(mockDoc.uri);
      jest.spyOn(mockAdapter, 'getWorkspaceFolder').mockReturnValue(undefined);
      mockGenLink.mockReturnValue(DetailedResult.success(createMockFormattedLink('src/file.ts#L1')));
      mockSendRouter.resolveDestination.mockResolvedValue({ canProceed: false });

      await generator.createLink();

      expect(mockSendRouter.sendToDestination).not.toHaveBeenCalled();
      expect(mockLogger.info).toHaveBeenCalledWith(
        {
          fn: 'generateLinkFromSelection',
          formattedLink: createMockFormattedLink('src/file.ts#L1'),
        },
        'Generated link: src/file.ts#L1',
      );
    });
  });

  describe('createLinkOnly', () => {
    it('sends to clipboard only when link generated', async () => {
      const { mockDoc, validated } = createValidatedResult();
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue(validated);
      jest.spyOn(mockAdapter, 'getActiveTextEditorUri').mockReturnValue(mockDoc.uri);
      jest.spyOn(mockAdapter, 'getWorkspaceFolder').mockReturnValue(undefined);
      const clipboardSpy = jest.spyOn(mockAdapter, 'writeTextToClipboard').mockResolvedValue(undefined);
      mockGenLink.mockReturnValue(DetailedResult.success(createMockFormattedLink('src/file.ts#L1')));

      await generator.createLinkOnly();

      expect(clipboardSpy).toHaveBeenCalledWith('src/file.ts#L1');
      expect(mockFeedbackProvider.provideCopyFeedback).toHaveBeenCalledWith('CONTENT_NAME_RANGELINK');
      expect(mockSendRouter.sendToDestination).not.toHaveBeenCalled();
      expect(mockSendRouter.resolveDestination).not.toHaveBeenCalled();
    });

    it('does nothing when no link generated', async () => {
      const clipboardSpy = jest.spyOn(mockAdapter, 'writeTextToClipboard').mockResolvedValue(undefined);
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue(undefined);

      await generator.createLinkOnly();

      expect(clipboardSpy).not.toHaveBeenCalled();
      expect(mockFeedbackProvider.provideCopyFeedback).not.toHaveBeenCalled();
      expect(mockSendRouter.sendToDestination).not.toHaveBeenCalled();
      expect(mockLogger.debug).toHaveBeenCalledWith({ fn: 'LinkGenerator.createLinkOnly' }, 'generateLinkFromSelection returned undefined, aborting');
    });
  });

  describe('createPortableLink', () => {
    it('generates Portable link type', async () => {
      const { mockDoc, validated } = createValidatedResult();
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue(validated);
      jest.spyOn(mockAdapter, 'getActiveTextEditorUri').mockReturnValue(mockDoc.uri);
      jest.spyOn(mockAdapter, 'getWorkspaceFolder').mockReturnValue(undefined);
      const link = createMockFormattedLink('src/file.ts#L1');
      mockGenLink.mockReturnValue(DetailedResult.success(link));
      mockSendRouter.resolveDestination.mockResolvedValue({
        canProceed: true,
        bindPerformed: false,
      });

      await generator.createPortableLink();

      const expectedViewColumn = mockAdapter.getActiveEditorViewColumn();
      expect(mockSendRouter.sendToDestination).toHaveBeenCalledTimes(1);
      expect(mockSendRouter.sendToDestination).toHaveBeenCalledWith(
        {
          control: {
            contentType: 'Link',
          },
          content: {
            clipboard: 'src/file.ts#L1',
            send: { ...link, link: ' src/file.ts#L1 ' },
            sourceUri: mockDoc.uri,
            sourceViewColumn: expectedViewColumn,
          },
          strategies: {
            sendFn: expect.any(Function) as unknown,
            isEligibleFn: expect.any(Function) as unknown,
          },
          contentNameCode: 'CONTENT_NAME_PORTABLE_RANGELINK',
          fnName: 'deliverFormattedLink',
          selfPastePolicy: 'block-on-uri',
          writeClipboardOnSelfPasteBlock: true,
        },
        undefined,
      );
    });
  });

  describe('generateLinkFromSelection', () => {
    it('returns undefined when validation fails', async () => {
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue(undefined);

      await generator.createLink();

      expect(mockGenLink).not.toHaveBeenCalled();
    });

    it('aborts when dirty buffer warning returns Dismissed', async () => {
      const mockDoc = createMockDocument({
        uri: createMockUri('/workspace/src/file.ts'),
        isDirty: true,
      });
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue({
        editor: { document: mockDoc, selections: [createMockSelection({ isEmpty: false })] },
        selections: [createMockSelection({ isEmpty: false })],
      });
      const warningSpy = jest.spyOn(handleDirtyBufferWarningModule, 'handleDirtyBufferWarning').mockResolvedValue(DirtyBufferWarningResult.Dismissed);

      await generator.createLink();

      expect(warningSpy).toHaveBeenCalledTimes(1);
      expect(mockGenLink).not.toHaveBeenCalled();
    });

    it('aborts when dirty buffer warning returns SaveFailed', async () => {
      const mockDoc = createMockDocument({
        uri: createMockUri('/workspace/src/file.ts'),
        isDirty: true,
      });
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue({
        editor: { document: mockDoc, selections: [createMockSelection({ isEmpty: false })] },
        selections: [createMockSelection({ isEmpty: false })],
      });
      const warningSpy = jest.spyOn(handleDirtyBufferWarningModule, 'handleDirtyBufferWarning').mockResolvedValue(DirtyBufferWarningResult.SaveFailed);

      await generator.createLink();

      expect(warningSpy).toHaveBeenCalledTimes(1);
      expect(mockGenLink).not.toHaveBeenCalled();
    });

    it('shows error when link generation fails', async () => {
      const { mockDoc, validated } = createValidatedResult();
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue(validated);
      jest.spyOn(mockAdapter, 'getActiveTextEditorUri').mockReturnValue(mockDoc.uri);
      jest.spyOn(mockAdapter, 'getWorkspaceFolder').mockReturnValue(undefined);
      mockGenLink.mockReturnValue(DetailedResult.failure(new Error('generation failed')));

      await generator.createLink();

      expect(mockFeedbackProvider.showError).toHaveBeenCalledTimes(1);
      expect(formatMessageSpy).toHaveBeenCalledWith('ERROR_LINK_GENERATION_FAILED', {
        linkTypeName: 'link',
      });
      expect(mockLogger.error).toHaveBeenCalledTimes(1);
    });

    it('uses "portable link" in error message for Portable type', async () => {
      const { mockDoc, validated } = createValidatedResult();
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue(validated);
      jest.spyOn(mockAdapter, 'getActiveTextEditorUri').mockReturnValue(mockDoc.uri);
      jest.spyOn(mockAdapter, 'getWorkspaceFolder').mockReturnValue(undefined);
      mockGenLink.mockReturnValue(DetailedResult.failure(new Error('generation failed')));

      await generator.createPortableLink();

      expect(formatMessageSpy).toHaveBeenCalledWith('ERROR_LINK_GENERATION_FAILED', {
        linkTypeName: 'portable link',
      });
    });

    it('logs generated link on success', async () => {
      const { mockDoc, validated } = createValidatedResult();
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue(validated);
      jest.spyOn(mockAdapter, 'getActiveTextEditorUri').mockReturnValue(mockDoc.uri);
      jest.spyOn(mockAdapter, 'getWorkspaceFolder').mockReturnValue(undefined);
      const link = createMockFormattedLink('src/file.ts#L1C1-L5C10');
      mockGenLink.mockReturnValue(DetailedResult.success(link));
      jest.spyOn(mockAdapter, 'getActiveTextEditorUri').mockReturnValue(mockDoc.uri);
      jest.spyOn(mockAdapter, 'getWorkspaceFolder').mockReturnValue(undefined);
      mockSendRouter.resolveDestination.mockResolvedValue({ canProceed: false });

      await generator.createLink();

      expect(mockLogger.info).toHaveBeenCalledWith({ fn: 'generateLinkFromSelection', formattedLink: link }, `Generated link: ${link.link}`);
    });

    it('re-validates selections and uses post-save selections when warning returns SaveAndContinue', async () => {
      const preSaveSel = createMockSelection({
        isEmpty: false,
        start: { line: 4, character: 0 } as any,
        end: { line: 4, character: 10 } as any,
      });
      const postSaveSel = createMockSelection({
        isEmpty: false,
        start: { line: 3, character: 0 } as any,
        end: { line: 3, character: 10 } as any,
      });
      const mockDoc = createMockDocument({
        uri: createMockUri('/workspace/src/file.ts'),
        isDirty: true,
      });
      const mockEditor = createMockEditor({ document: mockDoc, selections: [postSaveSel] });
      mockSelectionValidator.validateSelectionsAndShowError
        .mockReturnValueOnce({ editor: mockEditor, selections: [preSaveSel] })
        .mockReturnValueOnce({ editor: mockEditor, selections: [postSaveSel] });
      jest.spyOn(handleDirtyBufferWarningModule, 'handleDirtyBufferWarning').mockResolvedValue(DirtyBufferWarningResult.SaveAndContinue);
      jest.spyOn(mockAdapter, 'getActiveTextEditorUri').mockReturnValue(mockDoc.uri);
      jest.spyOn(mockAdapter, 'getWorkspaceFolder').mockReturnValue(undefined);
      mockGenLink.mockReturnValue(DetailedResult.success(createMockFormattedLink('src/file.ts#L4C1-L4C11')));
      mockSendRouter.resolveDestination.mockResolvedValue({ canProceed: false });

      await generator.createLink();

      expect(mockSelectionValidator.validateSelectionsAndShowError).toHaveBeenCalledTimes(2);
      expect(mockGenLink).toHaveBeenCalledWith({
        referencePath: '/workspace/src/file.ts',
        document: mockDoc,
        selections: [postSaveSel],
        delimiters: DELIMITERS,
        linkType: 'regular',
        logger: mockLogger,
      });
      expect(mockLogger.debug).toHaveBeenCalledWith(
        {
          fn: 'generateLinkFromSelection',
          preSaveSelections: [{ index: 0, start: { line: 4, char: 0 }, end: { line: 4, char: 10 }, isEmpty: false }],
          postSaveSelections: [{ index: 0, start: { line: 3, char: 0 }, end: { line: 3, char: 10 }, isEmpty: false }],
        },
        'Re-read selections after Save & Continue to account for possible format-on-save shifts',
      );
    });

    it('aborts when post-save re-validation returns undefined', async () => {
      const mockDoc = createMockDocument({
        uri: createMockUri('/workspace/src/file.ts'),
        isDirty: true,
      });
      const mockEditor = createMockEditor({
        document: mockDoc,
        selections: [createMockSelection({ isEmpty: false })],
      });
      mockSelectionValidator.validateSelectionsAndShowError
        .mockReturnValueOnce({
          editor: mockEditor,
          selections: [createMockSelection({ isEmpty: false })],
        })
        .mockReturnValueOnce(undefined);
      jest.spyOn(handleDirtyBufferWarningModule, 'handleDirtyBufferWarning').mockResolvedValue(DirtyBufferWarningResult.SaveAndContinue);

      await generator.createLink();

      expect(mockSelectionValidator.validateSelectionsAndShowError).toHaveBeenCalledTimes(2);
      expect(mockGenLink).not.toHaveBeenCalled();
      expect(mockLogger.debug).toHaveBeenCalledWith({ fn: 'generateLinkFromSelection' }, 'Post-save re-validation returned no selections, aborting');
    });

    it('does NOT re-validate selections when warning returns ContinueAnyway', async () => {
      const mockDoc = createMockDocument({
        uri: createMockUri('/workspace/src/file.ts'),
        isDirty: true,
      });
      const sel = createMockSelection({ isEmpty: false });
      const mockEditor = createMockEditor({ document: mockDoc, selections: [sel] });
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue({
        editor: mockEditor,
        selections: [sel],
      });
      jest.spyOn(handleDirtyBufferWarningModule, 'handleDirtyBufferWarning').mockResolvedValue(DirtyBufferWarningResult.ContinueAnyway);
      jest.spyOn(mockAdapter, 'getActiveTextEditorUri').mockReturnValue(mockDoc.uri);
      jest.spyOn(mockAdapter, 'getWorkspaceFolder').mockReturnValue(undefined);
      mockGenLink.mockReturnValue(DetailedResult.success(createMockFormattedLink('src/file.ts#L1')));
      mockSendRouter.resolveDestination.mockResolvedValue({ canProceed: false });

      await generator.createLink();

      expect(mockSelectionValidator.validateSelectionsAndShowError).toHaveBeenCalledTimes(1);
      expect(mockSelectionValidator.mapSelectionsForLogging).not.toHaveBeenCalled();
    });
  });

  describe('deliverFormattedLink', () => {
    it('logs and sends link with padding mode', async () => {
      const { mockDoc, validated } = createValidatedResult();
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue(validated);
      jest.spyOn(mockAdapter, 'getActiveTextEditorUri').mockReturnValue(mockDoc.uri);
      jest.spyOn(mockAdapter, 'getWorkspaceFolder').mockReturnValue(undefined);
      const link = createMockFormattedLink('src/file.ts#L1');
      mockGenLink.mockReturnValue(DetailedResult.success(link));
      mockSendRouter.resolveDestination.mockResolvedValue({
        canProceed: true,
        bindPerformed: false,
      });

      await generator.createLink();

      expect(mockLogger.debug).toHaveBeenCalledWith(
        {
          fn: 'deliverFormattedLink',
          link: link.link,
          rawLink: link.rawLink,
        },
        'Sending link to destination',
      );
      expect(mockSendRouter.sendToDestination).toHaveBeenCalledTimes(1);
      const expectedViewColumn = mockAdapter.getActiveEditorViewColumn();
      expect(mockSendRouter.sendToDestination).toHaveBeenCalledWith(
        {
          control: {
            contentType: 'Link',
          },
          content: {
            clipboard: 'src/file.ts#L1',
            send: { ...link, link: ' src/file.ts#L1 ' },
            sourceUri: mockDoc.uri,
            sourceViewColumn: expectedViewColumn,
          },
          strategies: {
            sendFn: expect.any(Function) as unknown,
            isEligibleFn: expect.any(Function) as unknown,
          },
          contentNameCode: 'CONTENT_NAME_RANGELINK',
          fnName: 'deliverFormattedLink',
          selfPastePolicy: 'block-on-uri',
          writeClipboardOnSelfPasteBlock: true,
        },
        undefined,
      );
    });

    it('wires sendFn to sendLinkToDestination and isEligibleFn to link eligibility', async () => {
      const { mockDoc, validated } = createValidatedResult();
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue(validated);
      jest.spyOn(mockAdapter, 'getActiveTextEditorUri').mockReturnValue(mockDoc.uri);
      jest.spyOn(mockAdapter, 'getWorkspaceFolder').mockReturnValue(undefined);
      const link = createMockFormattedLink('src/file.ts#L1');
      mockGenLink.mockReturnValue(DetailedResult.success(link));
      mockSendRouter.resolveDestination.mockResolvedValue({
        canProceed: true,
        bindPerformed: false,
      });
      const strategies = captureSendStrategies<typeof link>(mockSendRouter.sendToDestination);

      await generator.createLink();

      expect(mockAdapter.getActiveTextEditorUri).toHaveBeenCalledWith();
      expect(mockAdapter.getWorkspaceFolder).toHaveBeenCalledWith(mockDoc.uri);
      expect(mockLogger.info).toHaveBeenCalledWith({ fn: 'generateLinkFromSelection', formattedLink: link }, 'Generated link: src/file.ts#L1');

      const destination = createMockPasteDestinationForSendRouter();
      await strategies.get().sendFn(link);
      await strategies.get().isEligibleFn(destination, link);

      expect(mockDestinationManager.sendLinkToDestination).toHaveBeenCalledWith(link);
      expect(destination.isEligibleForPasteLink).toHaveBeenCalledWith(link);
    });
  });

  describe('createTextFragmentLink', () => {
    it('generates text fragment link and sends to destination when bound', async () => {
      const { mockDoc, validated } = createValidatedResult();
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue(validated);
      jest.spyOn(mockAdapter, 'getActiveTextEditorUri').mockReturnValue(mockDoc.uri);
      jest.spyOn(mockAdapter, 'getWorkspaceFolder').mockReturnValue(undefined);
      mockGenerateTextFragmentLink.mockReturnValue(DetailedResult.success(TEXT_FRAGMENT_LINK));
      mockSendRouter.resolveDestination.mockResolvedValue({
        canProceed: true,
        bindPerformed: false,
      });

      await generator.createTextFragmentLink();

      const expectedViewColumn = mockAdapter.getActiveEditorViewColumn();
      expect(mockSendRouter.sendToDestination).toHaveBeenCalledTimes(1);
      expect(mockSendRouter.sendToDestination).toHaveBeenCalledWith(
        {
          control: {
            contentType: 'Text',
          },
          content: {
            clipboard: TEXT_FRAGMENT_LINK,
            send: PADDED_TEXT_FRAGMENT_LINK,
            sourceUri: mockDoc.uri,
            sourceViewColumn: expectedViewColumn,
          },
          strategies: {
            sendFn: expect.any(Function) as unknown,
            isEligibleFn: expect.any(Function) as unknown,
          },
          contentNameCode: 'CONTENT_NAME_TEXT_FRAGMENT',
          fnName: 'deliverTextFragment',
          selfPastePolicy: 'block-on-uri',
          writeClipboardOnSelfPasteBlock: true,
        },
        undefined,
      );
    });

    it('aborts when picker is cancelled', async () => {
      const { mockDoc, validated } = createValidatedResult();
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue(validated);
      jest.spyOn(mockAdapter, 'getActiveTextEditorUri').mockReturnValue(mockDoc.uri);
      jest.spyOn(mockAdapter, 'getWorkspaceFolder').mockReturnValue(undefined);
      mockGenerateTextFragmentLink.mockReturnValue(DetailedResult.success(TEXT_FRAGMENT_LINK));
      mockSendRouter.resolveDestination.mockResolvedValue({ canProceed: false });

      await generator.createTextFragmentLink();

      expect(mockSendRouter.sendToDestination).not.toHaveBeenCalled();
      expect(mockGenerateTextFragmentLink).toHaveBeenCalledWith({
        referencePath: '/workspace/src/file.ts',
        document: mockDoc,
        selections: validated.selections,
        logger: mockLogger,
      });
    });
  });

  describe('createTextFragmentLinkOnly', () => {
    it('sends to clipboard only when text fragment link generated', async () => {
      const { validated } = createValidatedResult();
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue(validated);
      jest.spyOn(mockAdapter, 'getWorkspaceFolder').mockReturnValue(undefined);
      const clipboardSpy = jest.spyOn(mockAdapter, 'writeTextToClipboard').mockResolvedValue(undefined);
      mockGenerateTextFragmentLink.mockReturnValue(DetailedResult.success(TEXT_FRAGMENT_LINK));

      await generator.createTextFragmentLinkOnly();

      expect(clipboardSpy).toHaveBeenCalledWith(TEXT_FRAGMENT_LINK);
      expect(mockFeedbackProvider.provideCopyFeedback).toHaveBeenCalledWith('CONTENT_NAME_TEXT_FRAGMENT');
      expect(mockSendRouter.sendToDestination).not.toHaveBeenCalled();
      expect(mockSendRouter.resolveDestination).not.toHaveBeenCalled();
    });

    it('does nothing when no text fragment link generated', async () => {
      const clipboardSpy = jest.spyOn(mockAdapter, 'writeTextToClipboard').mockResolvedValue(undefined);
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue(undefined);

      await generator.createTextFragmentLinkOnly();

      expect(clipboardSpy).not.toHaveBeenCalled();
      expect(mockFeedbackProvider.provideCopyFeedback).not.toHaveBeenCalled();
      expect(mockSendRouter.sendToDestination).not.toHaveBeenCalled();
      expect(mockLogger.debug).toHaveBeenCalledWith(
        { fn: 'LinkGenerator.createTextFragmentLinkOnly' },
        'generateTextFragmentLinkFromSelection returned undefined, aborting',
      );
    });
  });

  describe('generateTextFragmentLinkFromSelection', () => {
    it('returns undefined when validation fails', async () => {
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue(undefined);

      await generator.createTextFragmentLink();

      expect(mockGenerateTextFragmentLink).not.toHaveBeenCalled();
    });

    it('shows generic error when link generation fails with an unmapped code', async () => {
      const { validated } = createValidatedResult();
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue(validated);
      jest.spyOn(mockAdapter, 'getWorkspaceFolder').mockReturnValue(undefined);
      const error = new RangeLinkExtensionError({
        code: RangeLinkExtensionErrorCodes.GENERATE_LINK_NO_SELECTION,
        message: 'No selections provided',
        functionName: 'generateTextFragmentLink',
      });
      mockGenerateTextFragmentLink.mockReturnValue(DetailedResult.failure(error));

      await generator.createTextFragmentLinkOnly();

      expect(formatMessageSpy).toHaveBeenCalledWith('ERROR_TEXT_FRAGMENT_GENERATION_FAILED');
      expect(formatMessageSpy).not.toHaveBeenCalledWith('ERROR_TEXT_FRAGMENT_MULTIPLE_SELECTIONS');
      expect(formatMessageSpy).not.toHaveBeenCalledWith('ERROR_TEXT_FRAGMENT_SELECTION_IN_WHITESPACE_RUN');
      expect(formatMessageSpy).not.toHaveBeenCalledWith('ERROR_TEXT_FRAGMENT_TEXT_NOT_FOUND');
      expect(formatMessageSpy).not.toHaveBeenCalledWith('ERROR_TEXT_FRAGMENT_TEXT_NOT_UNIQUE');
      expect(mockFeedbackProvider.showError).toHaveBeenCalledTimes(1);
      expect(mockLogger.error).toHaveBeenCalledWith({ fn: 'generateTextFragmentLinkFromSelection', error }, 'Failed to generate text fragment link');
    });

    it('shows multiple-selection error when generation fails with MULTIPLE_SELECTIONS code', async () => {
      const { validated } = createValidatedResult();
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue(validated);
      jest.spyOn(mockAdapter, 'getWorkspaceFolder').mockReturnValue(undefined);
      const error = new RangeLinkExtensionError({
        code: RangeLinkExtensionErrorCodes.GENERATE_TEXT_FRAGMENT_MULTIPLE_SELECTIONS,
        message: 'Text fragment links require exactly one selection',
        functionName: 'generateTextFragmentLink',
        details: { selectionCount: 2 },
      });
      mockGenerateTextFragmentLink.mockReturnValue(DetailedResult.failure(error));

      await generator.createTextFragmentLinkOnly();

      expect(formatMessageSpy).toHaveBeenCalledWith('ERROR_TEXT_FRAGMENT_MULTIPLE_SELECTIONS');
      expect(formatMessageSpy).not.toHaveBeenCalledWith('ERROR_TEXT_FRAGMENT_SELECTION_IN_WHITESPACE_RUN');
      expect(formatMessageSpy).not.toHaveBeenCalledWith('ERROR_TEXT_FRAGMENT_TEXT_NOT_FOUND');
      expect(formatMessageSpy).not.toHaveBeenCalledWith('ERROR_TEXT_FRAGMENT_TEXT_NOT_UNIQUE');
      expect(mockFeedbackProvider.showError).toHaveBeenCalledTimes(1);
      expect(mockLogger.error).toHaveBeenCalledWith({ fn: 'generateTextFragmentLinkFromSelection', error }, 'Failed to generate text fragment link');
    });

    it('shows selection-in-whitespace-run error when generation fails with SELECTION_IN_WHITESPACE_RUN code', async () => {
      const { validated } = createValidatedResult();
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue(validated);
      jest.spyOn(mockAdapter, 'getWorkspaceFolder').mockReturnValue(undefined);
      const error = new RangeLinkExtensionError({
        code: RangeLinkExtensionErrorCodes.GENERATE_TEXT_FRAGMENT_SELECTION_IN_WHITESPACE_RUN,
        message: 'Selected text starts or ends inside a run of whitespace',
        functionName: 'generateTextFragmentLink',
      });
      mockGenerateTextFragmentLink.mockReturnValue(DetailedResult.failure(error));

      await generator.createTextFragmentLinkOnly();

      expect(formatMessageSpy).toHaveBeenCalledWith('ERROR_TEXT_FRAGMENT_SELECTION_IN_WHITESPACE_RUN');
      expect(formatMessageSpy).not.toHaveBeenCalledWith('ERROR_TEXT_FRAGMENT_MULTIPLE_SELECTIONS');
      expect(formatMessageSpy).not.toHaveBeenCalledWith('ERROR_TEXT_FRAGMENT_TEXT_NOT_FOUND');
      expect(formatMessageSpy).not.toHaveBeenCalledWith('ERROR_TEXT_FRAGMENT_TEXT_NOT_UNIQUE');
      expect(mockFeedbackProvider.showError).toHaveBeenCalledTimes(1);
      expect(mockLogger.error).toHaveBeenCalledWith({ fn: 'generateTextFragmentLinkFromSelection', error }, 'Failed to generate text fragment link');
    });

    it('shows text-not-unique error when generation fails with TEXT_NOT_UNIQUE code', async () => {
      const { validated } = createValidatedResult();
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue(validated);
      jest.spyOn(mockAdapter, 'getWorkspaceFolder').mockReturnValue(undefined);
      const error = new RangeLinkExtensionError({
        code: RangeLinkExtensionErrorCodes.GENERATE_TEXT_FRAGMENT_TEXT_NOT_UNIQUE,
        message: 'Selected text must be unique to generate a text fragment link',
        functionName: 'generateTextFragmentLink',
        details: { count: 3 },
      });
      mockGenerateTextFragmentLink.mockReturnValue(DetailedResult.failure(error));

      await generator.createTextFragmentLinkOnly();

      expect(formatMessageSpy).toHaveBeenCalledWith('ERROR_TEXT_FRAGMENT_TEXT_NOT_UNIQUE');
      expect(formatMessageSpy).not.toHaveBeenCalledWith('ERROR_TEXT_FRAGMENT_MULTIPLE_SELECTIONS');
      expect(formatMessageSpy).not.toHaveBeenCalledWith('ERROR_TEXT_FRAGMENT_SELECTION_IN_WHITESPACE_RUN');
      expect(formatMessageSpy).not.toHaveBeenCalledWith('ERROR_TEXT_FRAGMENT_TEXT_NOT_FOUND');
      expect(mockFeedbackProvider.showError).toHaveBeenCalledTimes(1);
      expect(mockLogger.error).toHaveBeenCalledWith({ fn: 'generateTextFragmentLinkFromSelection', error }, 'Failed to generate text fragment link');
    });

    it('shows text-not-found error when generation fails with TEXT_NOT_FOUND code', async () => {
      const { validated } = createValidatedResult();
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue(validated);
      jest.spyOn(mockAdapter, 'getWorkspaceFolder').mockReturnValue(undefined);
      const error = new RangeLinkExtensionError({
        code: RangeLinkExtensionErrorCodes.GENERATE_TEXT_FRAGMENT_TEXT_NOT_FOUND,
        message: 'Selected text does not start and end on word boundaries',
        functionName: 'generateTextFragmentLink',
      });
      mockGenerateTextFragmentLink.mockReturnValue(DetailedResult.failure(error));

      await generator.createTextFragmentLinkOnly();

      expect(formatMessageSpy).toHaveBeenCalledWith('ERROR_TEXT_FRAGMENT_TEXT_NOT_FOUND');
      expect(formatMessageSpy).not.toHaveBeenCalledWith('ERROR_TEXT_FRAGMENT_MULTIPLE_SELECTIONS');
      expect(formatMessageSpy).not.toHaveBeenCalledWith('ERROR_TEXT_FRAGMENT_SELECTION_IN_WHITESPACE_RUN');
      expect(formatMessageSpy).not.toHaveBeenCalledWith('ERROR_TEXT_FRAGMENT_TEXT_NOT_UNIQUE');
      expect(mockFeedbackProvider.showError).toHaveBeenCalledTimes(1);
      expect(mockLogger.error).toHaveBeenCalledWith({ fn: 'generateTextFragmentLinkFromSelection', error }, 'Failed to generate text fragment link');
    });
  });

  describe('deliverTextFragment', () => {
    it('logs and sends the text fragment with padding mode', async () => {
      const { mockDoc, validated } = createValidatedResult();
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue(validated);
      jest.spyOn(mockAdapter, 'getActiveTextEditorUri').mockReturnValue(mockDoc.uri);
      jest.spyOn(mockAdapter, 'getWorkspaceFolder').mockReturnValue(undefined);
      mockGenerateTextFragmentLink.mockReturnValue(DetailedResult.success(TEXT_FRAGMENT_LINK));
      mockSendRouter.resolveDestination.mockResolvedValue({
        canProceed: true,
        bindPerformed: false,
      });

      await generator.createTextFragmentLink();

      expect(mockLogger.debug).toHaveBeenCalledWith({ fn: 'deliverTextFragment', link: TEXT_FRAGMENT_LINK }, 'Sending text fragment link to destination');
      expect(mockSendRouter.sendToDestination).toHaveBeenCalledTimes(1);
      const expectedViewColumn = mockAdapter.getActiveEditorViewColumn();
      expect(mockSendRouter.sendToDestination).toHaveBeenCalledWith(
        {
          control: {
            contentType: 'Text',
          },
          content: {
            clipboard: TEXT_FRAGMENT_LINK,
            send: PADDED_TEXT_FRAGMENT_LINK,
            sourceUri: mockDoc.uri,
            sourceViewColumn: expectedViewColumn,
          },
          strategies: {
            sendFn: expect.any(Function) as unknown,
            isEligibleFn: expect.any(Function) as unknown,
          },
          contentNameCode: 'CONTENT_NAME_TEXT_FRAGMENT',
          fnName: 'deliverTextFragment',
          selfPastePolicy: 'block-on-uri',
          writeClipboardOnSelfPasteBlock: true,
        },
        undefined,
      );
    });

    it('wires sendFn to sendTextToDestination and isEligibleFn to content eligibility', async () => {
      const { mockDoc, validated } = createValidatedResult();
      mockSelectionValidator.validateSelectionsAndShowError.mockReturnValue(validated);
      jest.spyOn(mockAdapter, 'getActiveTextEditorUri').mockReturnValue(mockDoc.uri);
      jest.spyOn(mockAdapter, 'getWorkspaceFolder').mockReturnValue(undefined);
      mockGenerateTextFragmentLink.mockReturnValue(DetailedResult.success(TEXT_FRAGMENT_LINK));
      mockSendRouter.resolveDestination.mockResolvedValue({
        canProceed: true,
        bindPerformed: false,
      });
      const strategies = captureSendStrategies<string>(mockSendRouter.sendToDestination);

      await generator.createTextFragmentLink();

      expect(mockLogger.debug).toHaveBeenCalledWith({ fn: 'deliverTextFragment', link: TEXT_FRAGMENT_LINK }, 'Sending text fragment link to destination');

      const destination = createMockPasteDestinationForSendRouter();
      await strategies.get().sendFn(TEXT_FRAGMENT_LINK);
      await strategies.get().isEligibleFn(destination, TEXT_FRAGMENT_LINK);

      expect(mockDestinationManager.sendTextToDestination).toHaveBeenCalledWith(TEXT_FRAGMENT_LINK);
      expect(destination.isEligibleForPasteContent).toHaveBeenCalledWith(TEXT_FRAGMENT_LINK);
    });
  });
});
