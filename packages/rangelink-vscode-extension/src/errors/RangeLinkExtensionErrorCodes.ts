import { RangeLinkErrorCodes } from 'rangelink-core-ts';

/**
 * Extension-specific error codes for rangelink-vscode-extension.
 *
 * Architecture principles (inherited from rangelink-core-ts):
 * - No ERR_ prefix: If defined here, it's an error
 * - Values are descriptive strings (same as keys) for clear context in logs
 * - Categorized with comments for maintainability
 * - Alphabetical order within each category
 *
 * Please keep alphabetical order within each category for ease of maintenance.
 */
export enum RangeLinkExtensionSpecificCodes {
  //
  // Keep alphabetical order
  //
  BOOKMARK_ID_GENERATION_FAILED = 'BOOKMARK_ID_GENERATION_FAILED',
  BOOKMARK_NOT_FOUND = 'BOOKMARK_NOT_FOUND',
  BOOKMARK_SAVE_FAILED = 'BOOKMARK_SAVE_FAILED',
  BOOKMARK_STORE_NOT_AVAILABLE = 'BOOKMARK_STORE_NOT_AVAILABLE',
  CUSTOM_AI_NOT_FOUND_BY_EXTENSION_ID = 'CUSTOM_AI_NOT_FOUND_BY_EXTENSION_ID',
  DESTINATION_BIND_FAILED = 'DESTINATION_BIND_FAILED',
  DESTINATION_FOCUS_FAILED = 'DESTINATION_FOCUS_FAILED',
  DESTINATION_NOT_AVAILABLE = 'DESTINATION_NOT_AVAILABLE',
  DESTINATION_NOT_BOUND = 'DESTINATION_NOT_BOUND',
  DESTINATION_NOT_IMPLEMENTED = 'DESTINATION_NOT_IMPLEMENTED',
  EMPTY_SELECTION = 'EMPTY_SELECTION',
  FILE_PICKER_EMPTY_ITEMS = 'FILE_PICKER_EMPTY_ITEMS',
  GENERATE_LINK_NO_SELECTION = 'GENERATE_LINK_NO_SELECTION',
  GENERATE_LINK_SELECTION_CONVERSION_FAILED = 'GENERATE_LINK_SELECTION_CONVERSION_FAILED',
  GENERATE_LINK_SELECTION_EMPTY = 'GENERATE_LINK_SELECTION_EMPTY',
  GENERATE_TEXT_FRAGMENT_MULTIPLE_SELECTIONS = 'GENERATE_TEXT_FRAGMENT_MULTIPLE_SELECTIONS',
  GENERATE_TEXT_FRAGMENT_SELECTION_IN_WHITESPACE_RUN = 'GENERATE_TEXT_FRAGMENT_SELECTION_IN_WHITESPACE_RUN',
  GENERATE_TEXT_FRAGMENT_TEXT_NOT_FOUND = 'GENERATE_TEXT_FRAGMENT_TEXT_NOT_FOUND',
  GENERATE_TEXT_FRAGMENT_TEXT_NOT_UNIQUE = 'GENERATE_TEXT_FRAGMENT_TEXT_NOT_UNIQUE',
  LOG_CAPTURE_DISABLED = 'LOG_CAPTURE_DISABLED',
  MISSING_MESSAGE_CODE = 'MISSING_MESSAGE_CODE',
  SELECTION_CONVERSION_FAILED = 'SELECTION_CONVERSION_FAILED',
  TERMINAL_ITEM_MISSING_REFERENCE = 'TERMINAL_ITEM_MISSING_REFERENCE',
  TERMINAL_NOT_DEFINED = 'TERMINAL_NOT_DEFINED',
  TERMINAL_PICKER_EMPTY_ITEMS = 'TERMINAL_PICKER_EMPTY_ITEMS',
  TEST_FIXTURE_REGISTRY_DISABLED = 'TEST_FIXTURE_REGISTRY_DISABLED',
  UNEXPECTED_DESTINATION_KIND = 'UNEXPECTED_DESTINATION_KIND',
  //
  // Keep alphabetical order
  //
}

/**
 * Union type of all extension error codes.
 * Combines extension-specific codes with shared error codes.
 */
export type RangeLinkExtensionErrorCodes = RangeLinkExtensionSpecificCodes | RangeLinkErrorCodes;

/**
 * Merged error codes object.
 * Spread RangeLinkErrorCodes LAST — it already includes RangeLinkSpecificCodes + SharedErrorCodes.
 */
export const RangeLinkExtensionErrorCodes = {
  ...RangeLinkExtensionSpecificCodes,
  ...RangeLinkErrorCodes,
};
