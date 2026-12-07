import { RangeLinkExtensionError } from '../errors/RangeLinkExtensionError';
import { RangeLinkExtensionErrorCodes } from '../errors/RangeLinkExtensionErrorCodes';
import { ExtensionResult } from '../types';

import type { Logger } from '@couimet/logger-contract';
import { quoteLink } from 'rangelink-core-ts';
import { matchTextFragmentInDocument } from 'rangelink-text-fragment-ts';
import { formatTextFragment, isWordEndBoundary, isWordStartBoundary, normalizeEOL, TextFragmentErrorCodes } from 'text-fragment-ts';
import * as vscode from 'vscode';

/**
 * Options for generating a text fragment link from a single selection.
 */
export interface GenerateTextFragmentLinkOptions {
  /**
   * The reference path to include in the link (workspace-relative or absolute).
   */
  referencePath: string;

  /**
   * The document containing the selection.
   */
  document: vscode.TextDocument;

  /**
   * The selections to build the fragment from - must be exactly one
   * non-empty, non-rectangular selection.
   */
  selections: readonly vscode.Selection[];

  /**
   * Logger for debug/error output.
   */
  logger: Logger;
}

const FN_NAME = 'generateTextFragmentLink';

const createWordBoundaryError = (): RangeLinkExtensionError =>
  new RangeLinkExtensionError({
    code: RangeLinkExtensionErrorCodes.GENERATE_TEXT_FRAGMENT_TEXT_NOT_FOUND,
    message: 'Selected text does not start and end on word boundaries',
    functionName: FN_NAME,
  });

/**
 * Offset of a position in the normalized document text, which is the space the
 * policy matcher reports its matches in. Each preceding line contributes its
 * length plus the single line break normalization leaves behind.
 */
const toNormalizedOffset = (normalizedDocumentText: string, position: vscode.Position): number => {
  const lines = normalizedDocumentText.split('\n');
  let offset = position.character;
  for (let line = 0; line < position.line; line++) {
    offset += lines[line].length + 1;
  }
  return offset;
};

/**
 * Generate a text fragment link (`<path>:~:text=<start>`) from a single editor
 * selection.
 *
 * This is a pure utility function that:
 * - Requires exactly one non-empty selection (rectangular and multi-cursor
 *   selections surface as multiple VSCode selections and are refused)
 * - Extracts the selected text via `document.getText(selection)`
 * - Normalizes CRLF to LF on both the selection and the whole document so the
 *   emitted directive never carries `%0D`
 * - Requires the normalized selection text to match at exactly one place, and
 *   that place to be the selection's own location, under
 *   `matchTextFragmentInDocument`, the same matcher that navigation uses, so
 *   every generated link resolves to the text the user selected
 * - Delegates percent-encoding and `MAX_LINK_LENGTH` enforcement to the text
 *   fragment package's `formatTextFragment`, which percent-encodes the
 *   LF-normalized text
 * - Applies `quoteLink` from core, because the codec returns a raw unquoted
 *   link and outbound quoting policy lives with the caller
 *
 * The match uses the policy package's defaults: the `prefer-sensitive` case
 * policy and the codec's candidate maximum. The exact pass runs first, so a
 * selection that occurs exactly once keeps its link even when another
 * occurrence differs by case. A selection that starts or ends inside a word is
 * refused with a message that names the word-boundary rule, whether the matcher
 * resolves it nowhere, at a different occurrence, or at several places. A
 * word-bounded selection whose edge falls inside a run of whitespace is refused
 * with a message that names whitespace, because the matcher reports the whole
 * run it collapsed.
 *
 * The function does NOT show error messages - the caller is responsible for
 * presenting errors to the user appropriately.
 *
 * @param options - Configuration for link generation
 * @returns Result containing the full quoted link string on success, or an error on failure
 */
export const generateTextFragmentLink = (options: GenerateTextFragmentLinkOptions): ExtensionResult<string> => {
  const { referencePath, document, selections, logger } = options;
  const logCtx = { fn: FN_NAME };

  if (selections.length === 0) {
    const error = new RangeLinkExtensionError({
      code: RangeLinkExtensionErrorCodes.GENERATE_LINK_NO_SELECTION,
      message: 'No selections provided',
      functionName: FN_NAME,
    });
    logger.debug(logCtx, 'No selections provided');
    return ExtensionResult.err(error);
  }

  const hasNonEmptySelection = selections.some((selection) => !selection.isEmpty);
  if (!hasNonEmptySelection) {
    const error = new RangeLinkExtensionError({
      code: RangeLinkExtensionErrorCodes.GENERATE_LINK_SELECTION_EMPTY,
      message: 'All selections are empty',
      functionName: FN_NAME,
    });
    logger.debug(logCtx, 'All selections are empty');
    return ExtensionResult.err(error);
  }

  if (selections.length > 1) {
    const error = new RangeLinkExtensionError({
      code: RangeLinkExtensionErrorCodes.GENERATE_TEXT_FRAGMENT_MULTIPLE_SELECTIONS,
      message: 'Text fragment links require exactly one selection',
      functionName: FN_NAME,
      details: { selectionCount: selections.length },
    });
    logger.debug({ ...logCtx, selectionCount: selections.length }, 'Text fragment links require exactly one selection');
    return ExtensionResult.err(error);
  }

  const selection = selections[0];
  const normalizedSelectionText = normalizeEOL(document.getText(selection));
  const normalizedDocumentText = normalizeEOL(document.getText());

  const selectionStart = toNormalizedOffset(normalizedDocumentText, selection.start);
  const selectionEnd = selectionStart + normalizedSelectionText.length;
  // The boundary test reads the characters that touch each selection edge, and
  // whitespace collapsing never turns a word character into a non-word one, so
  // the raw offsets of the normalized text are the right place to test them.
  const selectionIsWordBounded = isWordStartBoundary(normalizedDocumentText, selectionStart) && isWordEndBoundary(normalizedDocumentText, selectionEnd);

  const matched = matchTextFragmentInDocument(normalizedDocumentText, { start: normalizedSelectionText });
  if (!matched.success) {
    if (matched.error.code !== TextFragmentErrorCodes.MATCH_TOO_MANY_CANDIDATES) {
      logger.error({ ...logCtx, error: matched.error }, 'Failed to match selected text');
      return ExtensionResult.err(matched.error);
    }
    const maximum = matched.error.details?.maximum;
    const error = new RangeLinkExtensionError({
      code: RangeLinkExtensionErrorCodes.GENERATE_TEXT_FRAGMENT_TEXT_NOT_UNIQUE,
      message: 'Selected text must be unique to generate a text fragment link',
      functionName: FN_NAME,
      details: { maximum },
    });
    logger.debug({ ...logCtx, maximum }, 'Selected text matches more than the candidate maximum');
    return ExtensionResult.err(error);
  }

  const outcome = matched.value;
  if (outcome.status === 'not-found') {
    logger.debug({ ...logCtx }, 'Selected text does not resolve on word boundaries');
    return ExtensionResult.err(createWordBoundaryError());
  }

  if (outcome.status === 'ambiguous') {
    const count = outcome.candidates.length;
    if (!selectionIsWordBounded) {
      logger.debug({ ...logCtx, count }, 'Selected text starts or ends inside a word');
      return ExtensionResult.err(createWordBoundaryError());
    }
    const error = new RangeLinkExtensionError({
      code: RangeLinkExtensionErrorCodes.GENERATE_TEXT_FRAGMENT_TEXT_NOT_UNIQUE,
      message: 'Selected text must be unique to generate a text fragment link',
      functionName: FN_NAME,
      details: { count },
    });
    logger.debug({ ...logCtx, count }, 'Selected text is not unique in document');
    return ExtensionResult.err(error);
  }

  // A selection that starts or ends inside a word is rejected at its own
  // position, so the matcher can settle on a different occurrence of the same
  // text. Only a match at the selection's offsets describes what the user
  // selected. A word-bounded selection can still miss by a whitespace run,
  // because the matcher reports the whole run it collapsed.
  if (outcome.start !== selectionStart || outcome.end !== selectionEnd) {
    const offsets = { matchedStart: outcome.start, matchedEnd: outcome.end, selectionStart, selectionEnd };
    if (!selectionIsWordBounded) {
      logger.debug({ ...logCtx, ...offsets }, 'Selected text resolves to a different location than the selection');
      return ExtensionResult.err(createWordBoundaryError());
    }
    const error = new RangeLinkExtensionError({
      code: RangeLinkExtensionErrorCodes.GENERATE_TEXT_FRAGMENT_SELECTION_IN_WHITESPACE_RUN,
      message: 'Selected text starts or ends inside a run of whitespace',
      functionName: FN_NAME,
    });
    logger.debug({ ...logCtx, ...offsets }, 'Selected text starts or ends inside a run of whitespace');
    return ExtensionResult.err(error);
  }

  const result = formatTextFragment(referencePath, { start: normalizedSelectionText });
  if (!result.success) {
    logger.error({ ...logCtx, error: result.error }, 'Failed to generate text fragment link');
    return ExtensionResult.err(result.error);
  }

  const link = quoteLink(result.value, referencePath);
  logger.info({ ...logCtx, link }, `Generated text fragment link: ${link}`);
  return ExtensionResult.ok(link);
};
