const CONTROL_OR_BIDI_CHARACTER = /[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u;

const VISIBLE_CHARACTER = /[^\p{Cf}\s]/u;

export const HIDDEN_CHARACTER_MESSAGE = 'Remove the hidden or control characters from the name.';

export function hasControlOrBidiCharacter(text: string): boolean {
  return CONTROL_OR_BIDI_CHARACTER.test(text);
}

export function hasVisibleCharacter(text: string): boolean {
  return VISIBLE_CHARACTER.test(text);
}
