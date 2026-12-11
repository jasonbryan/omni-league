// Vendored from spartan helm 1.11.0 (`@spartan-ng/cli` 1.11.0 `select` templates, matching the installed `@spartan-ng/brain` 1.11.0),
// with the Nova style's `spartan-select-*` classes (`style-nova.css`) inlined as static strings.
// Local changes, to keep when re-copying from upstream (tag: helm-1.11.0):
// - not copied: the select's placeholder, values, values-content, value-template, multiple, separator, scroll-up, and scroll-down
//   parts, which no form uses;
// - static host classes in place of `classes()` and `hlm()`, so a chunk that uses the select carries no class-merging code;
// - no `dark:` classes (the app has no dark theme), outline-removing classes (the solid `:focus-visible` outline in src/styles/base.css
//   is the focus indicator), focus border or ring classes, or `data-disabled` classes on an item;
// - the trigger is a component on the page's own `<button brnSelectTrigger hlmSelectTrigger>`, with no `hlm-select-trigger` element
//   around it and no `BrnFieldControlDescribedBy`. The page sets `id`, `aria-describedby`, and the field's
//   `data-matches-spartan-invalid`, as `ui/field` requires, and sets invalid through brain's `forceInvalid` input, which sets
//   `aria-invalid` and `data-matches-spartan-invalid` on the trigger, so the page binds neither there;
// - the trigger is `h-9` and `w-full` where Nova has `h-8` and `w-fit`, as `ui/input` is, and the trigger and each item hold the
//   44px `pointer: coarse` height through their `data-slot` in src/styles/base.css;
// - the trigger dispatches a bubbling `change` event when the user chooses, because brain's select fires none and `PageSafety`
//   counts a field after `change`;
// - the trigger's template has no `import type { ClassValue } from 'cn'` (an upstream typo), and its icon is drawn inside it;
// - `HlmSelect` lists `provideSpartanOverlay(BrnOverlayService)` in its `providers`, as `HlmPopover` does;
// - the value is a `min-w-0 truncate` span in place of the trigger's `*:data-[slot=select-value]` classes, and has no `data-hidden`
//   class;
// - the content has no scroll buttons, and takes its animation classes from `ui/popover/hlm-popover-content.ts`.
import { BrnSelectTrigger } from '@spartan-ng/brain/select';
import { HlmSelect } from './hlm-select';
import { HlmSelectContent } from './hlm-select-content';
import { HlmSelectGroup } from './hlm-select-group';
import { HlmSelectItem } from './hlm-select-item';
import { HlmSelectLabel } from './hlm-select-label';
import { HlmSelectPortal } from './hlm-select-portal';
import { HlmSelectTrigger } from './hlm-select-trigger';
import { HlmSelectValue } from './hlm-select-value';

export * from './hlm-select';
export * from './hlm-select-content';
export * from './hlm-select-group';
export * from './hlm-select-item';
export * from './hlm-select-label';
export * from './hlm-select-portal';
export * from './hlm-select-trigger';
export * from './hlm-select-value';

// `BrnSelectTrigger` is listed so a page that writes `<button brnSelectTrigger hlmSelectTrigger>` imports one array.
export const HlmSelectImports = [
  BrnSelectTrigger,
  HlmSelect,
  HlmSelectContent,
  HlmSelectGroup,
  HlmSelectItem,
  HlmSelectLabel,
  HlmSelectPortal,
  HlmSelectTrigger,
  HlmSelectValue,
] as const;
