# Astryx 0.7.21 컴포넌트 참조 (scripts/build-astryx-ref.mjs 로 생성)
모든 컴포넌트는 '@astryxdesign/core' 에서 이름으로 import 한다.

## Theme
Wraps a subtree with a specific Astryx theme.
Usage: `<Theme theme={...}>...</Theme>`
- theme (필수): `DefinedTheme` — Theme object to apply.
- children (필수): `ReactNode` — Content to render with the theme.
- mode: `'light' | 'dark' | 'system'` = `'system'` — Color mode.

## AppShell
AppShell is the page shell for an application.
- children: `ReactNode` — Main content area, rendered inside a <main> element.
- contentPadding: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` = `0` — Padding for the main content area.
- topNav: `ReactNode` — Top navigation slot, typically TopNav.
- sideNav: `ReactNode` — Side navigation slot, typically SideNav.
- mobileNav: `ReactNode` — Mobile navigation configuration.
- banner: `ReactNode` — Banner slot for system-wide announcements, placed above the topNav.
- height: `'fill' | 'auto'` = `'fill'` — Height behavior: 'fill' makes the shell fill the viewport (100dvh) wit
- variant: `'wash' | 'surface' | 'section' | 'elevated'` = `'elevated'` — Navigation background style controlling how nav areas contrast with co

## TopNav
TopNav is a horizontal navigation bar for product-level navigation in application headers.
- heading: `ReactNode` — Heading slot content (logo, brand): positioned at the left edge of the
- startContent: `ReactNode` — Start content slot for navigation items or breadcrumbs: positioned aft
- children: `ReactNode` — Alias for startContent.
- centerContent: `ReactNode` — Center content slot (tabs, search bar, primary navigation): when provi
- endContent: `ReactNode` — End content slot for search, icons, or user profile: positioned at the
- label: `string` = `'Top navigation'` — Accessible label for the navigation landmark, applied as aria-label on

## TopNavHeading
Product/suite/account heading for the TopNav heading slot.
- logo: `ReactNode` — Logo element to display before the heading text.
- heading: `string` — Product/app name displayed as the primary heading text.
- headingHref: `string` — Link for the heading text (e.g
- superheading: `string` — Text above the heading (e.g
- superheadingHref: `string` — Link for the superheading text (e.g
- subheading: `string` — Text below the heading (e.g
- subheadingHref: `string` — Link for the subheading text.
- headerEndContent: `ReactNode` — Content rendered at the trailing edge of the heading row (e.g
- menu: `ReactNode` — Menu content shown in a popover dropdown.

## TopNavItem
Navigation link item for use in TopNav startContent: renders as an anchor with hover and selected states.
Usage: `<TopNavItem label="..." />`
- label (필수): `string` — Accessible label for the nav item.
- href: `string` — Navigation target URL.
- isSelected: `boolean` = `false` — Whether this nav item is currently selected.
- isDisabled: `boolean` = `false` — Whether the nav item is disabled.
- isIconOnly: `boolean` = `false` — Renders the item as a square icon-only element.
- icon: `ReactNode` — Optional icon to display before the label.
- children: `ReactNode` — Custom content to render instead of the label text.

## SideNav
A sidebar navigation component for organizing application pages with sections, nested items, and icons.
- header: `ReactNode` — Header area (typically SideNavHeading).
- topContent: `ReactNode` — Content below the header, e.g., a create button.
- children: `ReactNode` — Navigation sections and items.
- footer: `ReactNode` — Footer area above the icon bar.
- footerIcons: `ReactNode` — Footer icon bar.
- collapsible: `boolean | { defaultIsCollapsed?: boolean; isCollapsed?: boolean; onCollapsedChange?: (isCollapsed: boolean) => void; ha = `false` — Enables collapse behavior.
- resizable: `boolean | { defaultWidth?: number; minWidth?: number; maxWidth?: number; autoSaveId?: string; onWidthChange?: (width: n = `false` — Enables a resize handle at the inline-end edge.
- handleRef: `Ref<SideNavImperativeCollapseHandle>` — Deprecated.

## SideNavSection
Section grouping with an optional title, subtitle, and end content.
Usage: `<SideNavSection title="..." />`
- title (필수): `string` — Section title.
- subtitle: `string` — Section subtitle.
- children: `ReactNode` — Section items.
- endContent: `ReactNode` — Content at the inline end of the section header, after the title: on t
- isHeaderHidden: `boolean` = `false` — Visually hides the section header.

## SideNavItem
Navigation item with icon, selected state, optional end content, and nesting support via children.
Usage: `<SideNavItem label="..." />`
- label (필수): `string` — Item label.
- icon: `ReactNode | IconType` — Icon displayed in the outline (unselected) variant; pass a built-in me
- selectedIcon: `ReactNode | IconType` — Icon displayed when the item is selected (filled variant); pass a buil
- isSelected: `boolean` = `false` — Marks this item as the current page.
- isDisabled: `boolean` = `false` — Disabled state.
- href: `string` — Navigation URL.
- onClick: `(e: MouseEvent) => void` — Click handler.
- endContent: `ReactNode` — Passive content only (badges, counts), after the label and before any 
- actions: `ReactNode` — Row-level secondary controls (icon buttons, menus) rendered as sibling
- children: `ReactNode` — Sub-items for nesting.
- collapsible: `boolean | { defaultIsCollapsed?: boolean, isCollapsed?: boolean, onCollapsedChange?: (isCollapsed: boolean) => void }` = `false` — Enables collapse behavior for items with children.

## Layout
Layout is a general five-slot primitive for arranging header, start, content, end, and footer regions within a page or bounded container.
- content: `ReactNode` — Content slot (center).
- header: `ReactNode` — Header slot.
- footer: `ReactNode` — Footer slot.
- start: `ReactNode` — Logical-start slot (left in LTR).
- end: `ReactNode` — Logical-end slot (right in LTR).
- height: `'fill' | 'auto'` = `'fill'` — Height behavior: fill the container's height or grow with content.
- contentWidth: `SizeValue` — Maximum width of the aligned content within each slot (header, content
- padding: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Padding at the layout's outer edges using the spacing scale.
- children: `ReactNode` — Shorthand for the content slot: `<Layout>{main}</Layout>` is the same 
- defaultHasDividers: `boolean` — Default divider visibility for LayoutHeader and LayoutFooter children.

## LayoutHeader
Top bar for page titles, app bars, and toolbars.
- children: `ReactNode` — Header content.
- hasDivider: `boolean` = `false` — Border at bottom edge.
- height: `SizeValue` — Header height.
- label: `string` — Accessible label for the landmark element.
- padding: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Internal padding on every edge, using the spacing scale.
- paddingBlockEnd: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Block-end (bottom) padding, using the spacing scale.
- role: `AriaRole` — ARIA landmark role.

## LayoutContent
Scrollable main content area.
- children: `ReactNode` — Content.
- padding: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Internal padding using the spacing scale.
- isScrollable: `boolean` = `true` — Enable scrollable overflow.
- label: `string` — Accessible label for the landmark element.
- role: `AriaRole` — ARIA landmark role.

## LayoutPanel
Sidebar for navigation, settings, or inspector panels.
- children: `ReactNode` — Panel content.
- hasDivider: `boolean` = `false` — Line on the edge that faces the content: the inline end in the start s
- padding: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Internal padding on every edge, using the spacing scale.
- isScrollable: `boolean` = `true` — Enable scrollable overflow.
- label: `string` — Accessible label for the landmark element.
- role: `AriaRole` — ARIA landmark role.
- width: `number | string` — Width of the panel.
- resizable: `ResizableRegion | ResizableProps` — The output of useResizable(), or its props.

## LayoutFooter
Bottom bar for action bars, pagination, and status bars.
- children: `ReactNode` — Footer content.
- hasDivider: `boolean` = `false` — Border at top edge.
- height: `SizeValue` — Footer height.
- label: `string` — Accessible label for the landmark element.
- padding: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Internal padding on every edge, using the spacing scale.
- role: `AriaRole` — ARIA landmark role.

## Section
Section is the correct way to create page regions and group related content on a page.
Usage: `import * as stylex from '@stylexjs/stylex'; import {Section} from '@astryxdesign/core/Section'; const styles = stylex.create({ centered: {marginInlineStart: 'auto', marginInlineEnd: 'auto'}, }); function Page({children}: {children: React.ReactNode}) { return ( <Section maxWidth={1280} xstyle={styles.centered}> {children} </Section> ); }`
- variant: `'section' | 'transparent' | 'muted'` = `'section'` — Background variant applied to the section container.
- width: `SizeValue` — Width of the section; a number is interpreted as pixels, a string is u
- height: `SizeValue` — Height of the section; a number is interpreted as pixels, a string is 
- maxWidth: `SizeValue` — Maximum width of the section.
- minHeight: `SizeValue` — Minimum height of the section.
- children: `ReactNode` — Content rendered inside the section.
- dividers: `Array<'top' | 'bottom' | 'start' | 'end'>` — Which sides of the section have divider borders.
- padding: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` = `4` — Internal padding using the spacing scale (0, 0.5, 1, 1.5, 2, 3, 4, 5, 
- paddingInline: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Inline (horizontal) padding override.
- paddingInlineStart: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Inline-start padding override (left in LTR, right in RTL).

## Stack
Stack arranges items in a row or column with consistent spacing.

## HStack
parentDoc: Stack.
- gap: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Spacing step (number literal): 0, 0.5, 1, 1.5, 2, 3, 4, 5, 6, 8, 10.
- padding: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Inner padding on all sides, using the spacing scale (0, 0.5, 1, 1.5, 2
- paddingInline: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Inline (horizontal) padding, using the spacing scale.
- paddingInlineStart: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Inline-start padding, using the spacing scale (left in LTR, right in R
- paddingInlineEnd: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Inline-end padding, using the spacing scale (right in LTR, left in RTL
- paddingBlock: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Block (vertical) padding, using the spacing scale.
- paddingBlockStart: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Block-start (top) padding, using the spacing scale.
- paddingBlockEnd: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Block-end (bottom) padding, using the spacing scale.
- isScrollable: `boolean` = `false` — Enables scrollable overflow (overflow: auto).
- width: `SizeValue` — Width of the stack container.

## VStack
parentDoc: Stack.
- gap: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Spacing step (number literal): 0, 0.5, 1, 1.5, 2, 3, 4, 5, 6, 8, 10.
- padding: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Inner padding on all sides, using the spacing scale (0, 0.5, 1, 1.5, 2
- paddingInline: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Inline (horizontal) padding, using the spacing scale.
- paddingInlineStart: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Inline-start padding, using the spacing scale (left in LTR, right in R
- paddingInlineEnd: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Inline-end padding, using the spacing scale (right in LTR, left in RTL
- paddingBlock: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Block (vertical) padding, using the spacing scale.
- paddingBlockStart: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Block-start (top) padding, using the spacing scale.
- paddingBlockEnd: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Block-end (bottom) padding, using the spacing scale.
- isScrollable: `boolean` = `false` — Enables scrollable overflow (overflow: auto).
- width: `SizeValue` — Width of the stack container.

## Grid
A CSS grid layout container for arranging children in rows and columns.
- columns: `number | {minWidth: number, max?: number, repeat?: 'fill' | 'fit'}` — Column configuration.
- width: `SizeValue` — Container width.
- height: `SizeValue` — Container height.
- maxWidth: `SizeValue` — Maximum container width.
- minHeight: `SizeValue` — Minimum container height.
- gap: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Spacing between all items.
- rowGap: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Row spacing; overrides `gap` for the row axis.
- columnGap: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Column spacing; overrides `gap` for the column axis.
- rowHeight: `number` — Height of each implicit row track in pixels.
- align: `'start' | 'center' | 'end' | 'stretch'` — Vertical alignment of items (`align-items`).

## GridSpan
Grid item that spans multiple columns or rows.
- columns: `number | 'full'` — Columns to span; use `'full'` to span all explicit columns.
- rows: `number` — Rows to span.
- children: `ReactNode` — Content.

## Center
Center aligns content to the middle of its container.
- axis: `'both' | 'horizontal' | 'vertical'` = `'both'` — Which Center mode to use.
- width: `SizeValue` — Container width (px or CSS value).
- height: `SizeValue` — Container height (px or CSS value).
- maxWidth: `SizeValue` — Maximum container width (px or CSS value).
- minHeight: `SizeValue` — Minimum container height (px or CSS value).
- padding: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Inner padding on all sides, using the spacing scale (0, 0.5, 1, 1.5, 2
- paddingInline: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Logical inline-axis padding, using the spacing scale.
- paddingInlineStart: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Logical inline-start padding, using the spacing scale.
- paddingInlineEnd: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Logical inline-end padding, using the spacing scale.
- paddingBlock: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Logical block-axis padding, using the spacing scale.

## Divider
A visual separator that divides content into distinct sections.
- orientation: `'horizontal' | 'vertical'` = `'horizontal'` — Orientation of the divider.
- label: `ReactNode` — Optional label centered on the divider.
- variant: `'subtle' | 'strong'` = `'subtle'` — Visual weight of the divider line.
- isFullBleed: `boolean` = `false` — Extend the divider to container edges with negative margins.

## Card
Card is a bordered, elevated container for discrete, self-contained items: things you could reorder, remove, or interact with independently.
- width: `SizeValue` — Width of the card (number = pixels, string = used as-is).
- height: `SizeValue` — Height of the card (number = pixels, string = used as-is).
- maxWidth: `SizeValue` — Maximum width of the card.
- minHeight: `SizeValue` — Minimum height of the card.
- children: `ReactNode` — Content to render inside the card: one discrete item; a page’s people,
- padding: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` = `the theme's card padding (spacing step 4 with no theme)` — Internal padding using the spacing scale.
- variant: `'default' | 'transparent' | 'muted' | 'blue' | 'cyan' | 'gray' | 'green' | 'orange' | 'pink' | 'purple' | 'red' | 'teal = `'default'` — Background color variant.
- elevation: `'none' | 'low' | 'med' | 'high'` = `'none'` — Resting shadow depth.

## ClickableCard
An interactive card for navigation or action targets.
Usage: `<ClickableCard label="..." />`
- label (필수): `string` — Accessibility label.
- onClick: `(event: MouseEvent) => void` — Click handler: fires on card surface only.
- href: `string` — Navigation URL.
- target: `string` = `'_self'` — Link target.
- isDisabled: `boolean` = `false` — Disables the card and removes a link destination; the card keeps its t
- children: `ReactNode` — Card content.
- padding: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` = `4` — Inner padding.
- variant: `'default' | 'transparent' | 'muted' | 'blue' | 'cyan' | 'gray' | 'green' | 'orange' | 'pink' | 'purple' | 'red' | 'teal = `'default'` — Background color variant.
- elevation: `'none' | 'low' | 'med' | 'high'` = `'none'` — Resting shadow depth.
- width: `SizeValue` — Card width.
- height: `SizeValue` — Card height.

## SelectableCard
A card that toggles between selected and unselected states with an accent border.
Usage: `<SelectableCard label="..." />`
- label (필수): `string` — Accessible name of the card's checkbox, or of its radio in a single-ch
- isSelected: `boolean` — Controlled selection state.
- onChange: `(isSelected: boolean) => void` — Called when toggled.
- value: `string` — The value this card stands for in its card group's `value`.
- isDisabled: `boolean` = `false` — Disables the card.
- children: `ReactNode` — Card content.
- padding: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` = `4` — Inner padding.
- variant: `'default' | 'transparent' | 'muted' | 'blue' | 'cyan' | 'gray' | 'green' | 'orange' | 'pink' | 'purple' | 'red' | 'teal = `'default'` — Background color variant.
- elevation: `'none' | 'low' | 'med' | 'high'` = `'none'` — Resting shadow depth.
- width: `SizeValue` — Card width.
- height: `SizeValue` — Card height.

## SelectableCardGroup
Use it for a choice among a few rich options shown as cards: a plan, an appearance, a layout.
Usage: `<SelectableCardGroup label="..." value={...} onChange={...}>...</SelectableCardGroup>`
- label (필수): `string` — The group's visible label and accessible name.
- value (필수): `string | null | ReadonlyArray<string>` — The chosen value (`single`, `null` while none is chosen) or values (`m
- onChange (필수): `(value: string) => void | (value: string[]) => void` — Called with the chosen value (`single`) or the new list of values (`mu
- children (필수): `ReactNode` — SelectableCard cards, each with a `value` in place of isSelected and o
- type: `'single' | 'multiple'` = `'single'` — `single`: a radio group with one value.
- isLabelHidden: `boolean` = `false` — Hides the label visually; it still names the group.
- description: `string` — Helper text under the label, linked to the group.
- htmlName: `string` — The name the group's value is submitted under.
- isDisabled: `boolean` = `false` — Disables every card; they stay focusable and announce disabled.
- orientation: `'horizontal' | 'vertical'` = `'horizontal'` — `horizontal` wraps the cards in rows; `vertical` stacks them.
- containerXstyle: `StyleXStyles` — StyleX styles for the Field box around the label, description and card
- containerClassName: `string` — Class name for the Field box.
- containerStyle: `CSSProperties` — Inline styles for the Field box.
- controlXstyle: `StyleXStyles` — StyleX styles for the group element (role="radiogroup" or role="group"

## Heading
Semantic heading component that renders h1-h6 elements with themed styling, themed sizing via type scale tokens, and line-clamp truncation.
Usage: `<Heading level={...}>...</Heading>`
- level (필수): `1 | 2 | 3 | 4 | 5 | 6` — Heading level.
- children (필수): `ReactNode` — Heading content.
- type: `'display-1' | 'display-2' | 'display-3'` — Display type variant.
- weight: `'normal' | 'medium' | 'semibold' | 'bold'` — Explicit font-weight override.
- accessibilityLevel: `1 | 2 | 3 | 4 | 5 | 6` — Accessibility level override.
- color: `'primary' | 'secondary' | 'disabled' | 'placeholder' | 'accent' | 'inherit'` = `'primary'` — Text color.
- display: `'inline' | 'block'` = `'block'` — Display type.
- maxLines: `number` = `0` — Maximum lines before truncation.
- hasTruncateTooltip: `boolean | 'above' | 'below' | 'start' | 'end'` = `true` — Controls tooltip behavior for truncated text.
- wordBreak: `'break-word' | 'break-all'` — Word break behavior when truncating.
- textWrap: `'wrap' | 'nowrap' | 'balance' | 'pretty'` — Text wrapping behavior.
- justify: `'start' | 'center' | 'end'` = `'start'` — Text alignment (justification).

## Text
Text renders styled body text and headings from the theme.
Usage: `<Text>...</Text>`
- children (필수): `ReactNode` — Text content.
- type: `'body' | 'large' | 'label' | 'supporting' | 'code' | 'display-1' | 'display-2' | 'display-3' | 'inherit'` = `'body'` — Semantic text type.
- size: `'4xs' | '3xs' | '2xs' | 'xsm' | 'sm' | 'base' | 'lg' | 'xl' | '2xl' | '3xl' | '4xl'` — Explicit font size override.
- color: `'primary' | 'secondary' | 'disabled' | 'placeholder' | 'accent' | 'inherit'` — Text color.
- weight: `'normal' | 'medium' | 'semibold' | 'bold'` — Font weight override.
- display: `'inline' | 'block'` = `'inline'` — Display type.
- maxLines: `number` = `0` — Maximum lines before truncation.
- hasTruncateTooltip: `boolean | 'above' | 'below' | 'start' | 'end'` = `true` — Controls tooltip behavior for truncated text.
- wordBreak: `'break-word' | 'break-all'` — Word break behavior when truncating.
- textWrap: `'wrap' | 'nowrap' | 'balance' | 'pretty'` — Text wrapping behavior.
- justify: `'start' | 'center' | 'end'` = `'start'` — Text alignment (justification).

## Link
A styled anchor for inline and standalone text navigation.

## Button
Button triggers an action when clicked.
Usage: `<Button label="..." />`
- label (필수): `string` — Accessible label.
- variant: `'primary' | 'secondary' | 'ghost' | 'destructive'` = `'secondary'` — Visual style variant.
- size: `'sm' | 'md' | 'lg'` = `'md'` — Size variant.
- elevation: `'none' | 'low' | 'med' | 'high'` = `'none'` — Resting shadow depth for floating buttons (e.g
- type: `'button' | 'submit' | 'reset'` = `'button'` — HTML button type attribute.
- name: `string` — HTML name attribute for form submission.
- value: `string | number | readonly string[]` — HTML value attribute for form submission.
- form: `string` — Associates the button with a form element by ID.
- isLoading: `boolean` = `false` — Shows a loading spinner and blocks re-activation while staying focusab
- isInterruptible: `boolean` = `false` — Keep the button clickable while a clickAction is pending: the spinner 
- isDisabled: `boolean` = `false` — Disables the button.

## IconButton
A button that shows only an icon with no visible text.
Usage: `<IconButton label="..." icon={...} />`
- label (필수): `string` — Accessible label.
- icon (필수): `ReactNode` — Icon element rendered inside the button: `<Icon icon="close" />` for a
- variant: `'primary' | 'secondary' | 'ghost' | 'destructive'` = `'secondary'` — Visual style variant.
- size: `'sm' | 'md' | 'lg'` = `'md'` — Size variant.
- elevation: `'none' | 'low' | 'med' | 'high'` = `'none'` — Resting shadow depth.
- isLoading: `boolean` = `false` — Shows a loading spinner and blocks re-activation while staying focusab
- isDisabled: `boolean` = `false` — Disables the button.
- tooltip: `string` — Tooltip text shown on hover and keyboard focus.
- onClick: `(e: MouseEvent) => void` — Standard click handler.
- isInterruptible: `boolean` = `false` — Keep the button clickable while a clickAction is pending: the spinner 
- width: `SizeValue` — Width of the button.
- type: `'button' | 'submit' | 'reset'` = `'button'` — HTML button type attribute.

## ButtonGroup
ButtonGroup joins related actions into a single connected control.

## Icon
Icons are small visual symbols that represent actions, objects, or concepts.
Usage: `<Icon icon={...} />`
- icon (필수): `IconName | NamespacedIconName | ComponentType<SVGProps>` — Built-in meaning, or any SVG component from your icon library (`icon={
- color: `'primary' | 'secondary' | 'tertiary' | 'disabled' | 'accent' | 'info' | 'success' | 'error' | 'warning' | 'inherit' | ' = `'inherit'` — Color variant mapped to Astryx icon color tokens.
- size: `'xsm' | 'sm' | 'md' | 'lg'` = `Contextual; otherwise 'md'` — Icon size.
- variant: `IconVariant` — Requests the active theme's alternate artwork for a built-in meaning, 
- label: `string` — Accessible name for a MEANINGFUL, standalone icon (a status glyph or i

## Badge
Badge highlights a status or category at a glance.
Usage: `<Badge label={...} />`
- label (필수): `ReactNode` — Badge text content.
- variant: `'neutral' | 'info' | 'success' | 'warning' | 'error' | 'blue' | 'cyan' | 'green' | 'orange' | 'pink' | 'purple' | 'red' = `'neutral'` — Visual style variant; a status repeated on every item reads quieter as
- icon: `ReactNode` — Optional leading icon.

## Token
Token is a small, inline element for representing discrete pieces of associated data, like tags, categories, or selections.
Usage: `<Token label="..." />`
- label (필수): `string` — Text label displayed inside the token.
- size: `'sm' | 'md' | 'lg'` = `'md'` — The size of the token.
- color: `'default' | 'red' | 'orange' | 'yellow' | 'green' | 'teal' | 'cyan' | 'blue' | 'purple' | 'pink' | 'gray'` = `'default'` — Color variant of the token.
- icon: `ReactNode` — Optional icon rendered before the label.
- isDisabled: `boolean` = `false` — Whether the token is disabled; reduces opacity and blocks interactions
- onClick: `(e: React.MouseEvent) => void` — Click handler.
- href: `string` — Link URL.
- description: `string` — Accessible description applied via aria-description on the root elemen
- endContent: `ReactNode` — Content rendered after the label and before the remove button.
- isLabelHidden: `boolean` = `false` — Visually hides the label using a screen-reader-only clip technique; th

## StatusDot
A small colored dot that communicates status like online/offline presence or severity levels.
Usage: `<StatusDot variant="..." label="..." />`
- variant (필수): `'success' | 'warning' | 'error' | 'accent' | 'neutral'` — Semantic color variant.
- label (필수): `string` — Accessible label surfaced via aria-label.
- isPulsing: `boolean` = `false` — Enables a pulse animation; respects prefers-reduced-motion: reduce.
- tooltip: `string` — Tooltip text shown on hover to explain the status meaning.
- icon: `ReactNode` — Optional icon rendered centered inside the dot, painted in currentColo

## Avatar
Avatar represents a person or team with a profile photo, initials, or a default icon.
- src: `string` — Primary image source URL.
- fallbackSrc: `string` — Fallback image when primary fails.
- name: `string` — User name for initials and alt text.
- alt: `string` — Alt text (falls back to name).
- size: `'xsm' | 'sm' | 'md' | 'lg' | 'xl' | 16 | 20 | 24 | 28 | 32 | 36 | 40 | 48 | 60 | 64 | 72 | 96 | 128 | 144 | 180` = `'md'` — Avatar size: named sizes are 'xsm' (20px), 'sm' (24px), 'md' (36px), '
- shape: `'circle' | 'rounded' | 'square'` = `'circle'` — Shape variant of the avatar.
- status: `ReactNode` — Corner content for status indicators.
- tooltip: `string | boolean` = `true` — Tooltip shown on hover and keyboard focus.
- href: `string` — When set, the avatar renders as an interactive link (`<a>` or a custom
- target: `string` — Link target attribute.

## Thumbnail
Thumbnail displays a compact, square preview of an image attachment.
- src: `string` — Image source URL.
- alt: `string` — Alt text for the image.
- label: `string` — Accessible label (e.g
- onClick: `(e: React.MouseEvent) => void` — Click handler.
- isLoading: `boolean` = `false` — Shows skeleton (no src) or upload overlay (with src).
- isDisabled: `boolean` = `false` — Whether the thumbnail is disabled.
- showRemoveOn: `'always' | 'hover'` = `'hover'` — When the remove button is visible.

## AspectRatio
Maintains a fixed width-to-height ratio for its children as its container resizes.
Usage: `<AspectRatio ratio={...}>...</AspectRatio>`
- ratio (필수): `number` — Aspect ratio as width/height (e.g
- children (필수): `ReactNode` — Content positioned absolutely to fill the container.
- shape: `'rectangle' | 'ellipse'` = `'rectangle'` — Container shape.
- fit: `'cover' | 'contain' | 'center'` — How the child is sized inside the ratio box.

## Carousel
Carousel scrolls a row of items horizontally when they overflow the available width.
Usage: `<Carousel>...</Carousel>`
- children (필수): `ReactNode` — Carousel items rendered in a horizontal scroll container.
- gap: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4` = `1` — Gap between items using the spacing token scale.
- hasButtons: `boolean` = `true` — Show prev/next navigation buttons when content is scrollable.
- hasEdgeFade: `boolean` = `true` — Show a gradient edge-fade mask when content overflows, signalling that
- hasLoop: `boolean` = `false` — Wrap-around scrolling: next at the end scrolls to the start, prev at t
- hasSnap: `boolean | SnapPaging` = `false` — Snap each child to the start edge.
- padding: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Inline padding inside the scroll container, with matching scroll-paddi
- label: `string` = `'Carousel'` — Names the carousel region for assistive technology, such as "Featured 
- handleRef: `React.Ref<CarouselHandle>` — Imperative handle exposing scrollNext(), scrollPrev(), scrollTo(index)

## Banner
Banner shows a persistent message at the top of a page or section.
Usage: `<Banner status="..." title={...} />`
- status (필수): `'info' | 'warning' | 'error' | 'success'` — Status type controlling icon and color.
- title (필수): `ReactNode` — Title text or ReactNode displayed in the header.
- description: `ReactNode` — Description text rendered below the title in the header.
- icon: `ReactNode` — Override the default status icon.
- isDismissable: `boolean` = `false` — Whether the banner can be dismissed by the user.
- dismissLabel: `string` — Accessible name and visible tooltip for the dismiss button (pass it al
- endContent: `ReactNode` — Action content rendered in the header area, end-aligned.
- container: `'card' | 'section'` = `'card'` — Container type: card has border-radius; section is full-width with no 
- elevation: `'none' | 'low' | 'med' | 'high'` = `'none'` — Resting shadow depth.
- children: `ReactNode` — Content rendered in the card-background area below the colored header.
- collapsible: `boolean | {defaultIsOpen?: boolean; isOpen?: boolean; onOpenChange?: (isOpen: boolean) => void}` = `true` — Whether the content area (children) sits behind an expand/collapse tog

## EmptyState
EmptyState shows a placeholder when a content area has no data.
Usage: `<EmptyState title="..." />`
- title (필수): `string` — Primary message rendered as the configured heading level inside the em
- description: `string` — Optional secondary text providing additional context below the title.
- icon: `ReactNode` — Optional icon or illustration displayed above the title; rendered as d
- actions: `ReactNode` — Optional action buttons displayed below the description, laid out hori
- headingLevel: `1 | 2 | 3 | 4 | 5 | 6` = `3` — Controls only the rendered HTML heading tag (h1-h6) so the title fits 
- isCompact: `boolean` = `false` — Enables the compact variant with reduced spacing for constrained conte

## Skeleton
A pulsing placeholder that previews the shape of content while it loads.
- width: `number | string` = `'100%'` — Width in pixels (number) or CSS value (string).
- height: `number | string` = `'100%'` — Height in pixels (number) or CSS value (string).
- radius: `'none' | 0 | 1 | 2 | 3 | 4 | 'rounded'` = `3` — Border radius using design token scale.
- index: `number` = `0` — Index for staggered animation timing.

## ProgressBar
A horizontal bar showing the completion progress of a task.
Usage: `<ProgressBar label="..." />`
- label (필수): `string` — accessible label
- value: `number` = `0` — Current value (ignored when indeterminate).
- max: `number` = `100` — Maximum value.
- isLabelHidden: `boolean` = `false` — Visually hide the label (remains accessible).
- hasValueLabel: `boolean` = `false` — Show formatted value text (ignored when indeterminate).
- formatValueLabel: `(value: number, max: number) => string` — Custom value label formatter; defaults to a percentage string.
- variant: `'accent' | 'success' | 'warning' | 'error' | 'neutral'` = `'accent'` — Semantic color variant.
- isIndeterminate: `boolean` = `false` — Animated loading indicator for unknown progress.
- marks: `ReadonlyArray<{value: number; label: string}>` — Fixed target marks drawn on the track at values in the same 0..max sca
- isDisabled: `boolean` = `false` — Visually disabled state: grays out the fill and text.

## Field
Field is a low-level wrapper for custom, native, or third-party controls that do not already provide field label, description, and status UI.
Usage: `<Field label="..." inputID="...">...</Field>`
- label (필수): `string` — Label text for the field (always rendered for accessibility).
- inputID (필수): `string` — ID for the input element (used for the label htmlFor attribute).
- children (필수): `ReactNode` — The input or control to render.
- labelID: `string` — ID applied to the label element itself for group accessibility.
- isGroupLabel: `boolean` = `false` — Renders the label as a span for control groups (radiogroup, checkbox l
- isLabelHidden: `boolean` = `false` — Visually hide the label (still accessible to screen readers).
- isDisabled: `boolean` = `false` — Whether the associated input is disabled.
- description: `string` — Description text displayed between the label and input.
- descriptionID: `string` — ID for the description element (use for aria-describedby on the input)
- isOptional: `boolean` = `false` — Whether the field is optional (mutually exclusive with isRequired).
- isRequired: `boolean` = `false` — Whether the field is required (mutually exclusive with isOptional).
- labelIcon: `ReactNode | IconType` — Icon to display before the label text; pass a built-in meaning such as
- labelTooltip: `string` — Help text for an info button after the label, named "About {label}".

## FormLayout
A layout container that arranges form fields with consistent spacing and direction.
- direction: `'vertical' | 'horizontal' | 'horizontal-labels'` = `'vertical'` — Controls field arrangement.
- defaultOptionality: `'optional' | 'required'` — The state the form treats as its default, so only the exception shows 
- defaultEntryErrorBehavior: `'complete' | 'blur-or-enter'` — When DateInput, DateTimeInput, TimeInput, and NumberInput fields in th
- children: `ReactNode` — Form fields to arrange.

## TextInput
TextInput collects short-form text like names, emails, or search queries.
Usage: `<TextInput label="..." value="..." />`
- label (필수): `string` — Label text for the input: always rendered for accessibility.
- value (필수): `string` — Current value of the input.
- type: `'text' | 'password' | 'email' | 'search' | 'tel' | 'url'` = `'text'` — The HTML input type.
- onChange: `(value: string, e: ChangeEvent<HTMLInputElement>) => void` — Callback fired when the input value changes.
- changeAction: `(value: string, e: ChangeEvent<HTMLInputElement>) => void | Promise<void>` — Async action fired after onChange (if not prevented).
- size: `'sm' | 'md' | 'lg'` = `'md'` — Size variant of the input.
- isLabelHidden: `boolean` = `false` — Visually hides the label while keeping it accessible to screen readers
- description: `string` — Description text displayed between the label and input.
- isOptional: `boolean` = `false` — Displays an "Optional" indicator next to the label.
- isRequired: `boolean` = `false` — Displays a "Required" indicator next to the label and sets aria-requir
- isDisabled: `boolean` = `false` — Disables the input, preventing interaction and dimming the element.
- isReadOnly: `boolean` = `false` — Makes the input read-only: the value is shown at full opacity and stil

## TextArea
TextArea is a multi-line text input for collecting longer-form content like comments, descriptions, or messages.
Usage: `<TextArea label="..." value="..." />`
- label (필수): `string` — Label text for the textarea.
- value (필수): `string` — Current value of the textarea.
- onChange: `(value: string, e: ChangeEvent<HTMLTextAreaElement>) => void` — Callback fired when the textarea value changes.
- changeAction: `(value: string, e: ChangeEvent<HTMLTextAreaElement>) => void | Promise<void>` — Async action fired after onChange inside a React transition.
- isLabelHidden: `boolean` = `false` — Visually hides the label while keeping it accessible to screen readers
- description: `string` — Helper text displayed between the label and textarea.
- isOptional: `boolean` = `false` — Displays an "Optional" indicator next to the label.
- isRequired: `boolean` = `false` — Displays a "Required" indicator next to the label and sets aria-requir
- isDisabled: `boolean` = `false` — Disables the textarea, preventing interaction.
- isReadOnly: `boolean` = `false` — Makes the textarea read-only: the value is shown at full opacity and s
- disabledMessage: `string` — Explains why the textarea is disabled.
- isLoading: `boolean` = `false` — Puts the textarea in a loading state, showing a spinner inside the inp

## NumberInput
A form input for numeric values with built-in validation, min/max constraints, and step controls.
Usage: `<NumberInput label="..." value={...} onChange={...} />`
- label (필수): `string` — Label text for the input (always rendered for accessibility).
- value (필수): `number | null | undefined` — Current value of the input.
- onChange (필수): `(value: number) => void` — Callback fired when a valid text edit commits on blur or Enter, or whe
- size: `'sm' | 'md' | 'lg'` = `'md'` — Size variant.
- isLabelHidden: `boolean` — Visually hide the label (still accessible to screen readers).
- description: `string` — Description text displayed between the label and input.
- isOptional: `boolean` — Whether the field is optional (mutually exclusive with isRequired).
- isRequired: `boolean` — Whether the field is required (mutually exclusive with isOptional).
- isDisabled: `boolean` — Whether the input is disabled.
- isReadOnly: `boolean` = `false` — Makes the input read-only: the value is shown at full opacity and stil
- disabledMessage: `string` — Explains why the input is disabled.
- placeholder: `string` — Placeholder text.
- labelTooltip: `string` — Tooltip text to display in an info icon at the end of the label.

## Selector
A dropdown selector for choosing a single value from a list of options.
Usage: `<Selector label="..." options={...} />`
- label (필수): `string` — Label text for accessibility.
- options (필수): `SelectorOptionType[]` — Array of items: strings, objects with value/label/description/icon/dis
- value: `string | null` — Currently selected value: a string, or undefined to show the placehold
- onChange: `(value: string | null) => void` — Called with the selected option value; it receives null only when hasC
- changeAction: `(value: string | null) => void | Promise<void>` — Async action on change.
- hasClear: `boolean` = `false` — Shows a clear (×) button when a value is selected; with it, value beco
- hasSearch: `boolean` = `false` — Whether to show a search input for filtering options.
- searchPlaceholder: `string` = `'Search...'` — Placeholder text for the search input.
- emptyText: `ReactNode` = `'No options'` — Content shown in the dropdown panel when there are no options to show,
- emptySearchText: `ReactNode` = `'No results found'` — Content shown in the dropdown panel when a search query matches no opt
- placeholder: `string` = `'Select...'` — Placeholder text shown when no value is selected.
- size: `'sm' | 'md' | 'lg'` = `'md'` — Size variant for the selector.

## SelectorOption
Helper component for custom item rendering inside a Selector renderOption or renderValue function.
Usage: `<SelectorOption label={...} />`
- label (필수): `ReactNode` — Primary label text for the item.
- icon: `ReactNode | IconType` — Icon displayed before the label; pass a built-in meaning such as 'sear
- description: `ReactNode` — Secondary description text: below the label in the stacked layout, on 
- layout: `'stacked' | 'inline'` = `'stacked'` — How the label and description sit together.
- endContent: `ReactNode` — Additional content rendered after the label and description.

## CheckboxInput
CheckboxInput toggles a single on/off value.
Usage: `<CheckboxInput label="..." value={...} />`
- label (필수): `string` — Label text for the checkbox (always rendered for accessibility).
- value (필수): `boolean | 'indeterminate'` — Whether the checkbox is checked, unchecked, or indeterminate.
- isLabelHidden: `boolean` = `false` — Whether to visually hide the label (still accessible to screen readers
- description: `string` — Description text displayed below the label.
- onChange: `(checked: boolean, e: ChangeEvent<HTMLInputElement>) => void` — Callback fired when the checkbox state changes.
- changeAction: `(checked: boolean, e: ChangeEvent<HTMLInputElement>) => void | Promise<void>` — Async action on change.
- isLoading: `boolean` = `false` — Whether the checkbox is in a loading state.
- isDisabled: `boolean` = `false` — Whether the checkbox is disabled.
- htmlName: `string` — The HTML name attribute for the underlying checkbox input, useful for 
- disabledMessage: `string` — Explains why the checkbox is disabled.
- isReadOnly: `boolean` = `false` — Whether the checkbox is read-only.
- isOptional: `boolean` = `false` — Whether the field is optional.

## RadioList
A group of options where only one can be selected at a time.
Usage: `<RadioList label="..." value="..." onChange={...}>...</RadioList>`
- label (필수): `string` — Label text for the radio group (always rendered for accessibility).
- value (필수): `string` — The currently selected value.
- onChange (필수): `(value: string) => void` — Callback fired when the selected value changes.
- children (필수): `ReactNode` — RadioListItem elements.
- isLabelHidden: `boolean` = `false` — Whether to visually hide the label.
- description: `string` — Description text displayed below the label.
- orientation: `'vertical' | 'horizontal'` = `'vertical'` — Layout direction of the radio items.
- isDisabled: `boolean` = `false` — Whether all radio items are disabled.
- htmlName: `string` — The HTML name attribute shared by the radio inputs, useful for form su
- disabledMessage: `string` — Explains why the group is disabled.
- isRequired: `boolean` = `false` — Whether the radio group is required.
- isOptional: `boolean` = `false` — Whether the field is optional (mutually exclusive with isRequired).
- status: `{type: 'warning' | 'error' | 'success', message?: string}` — Status indicator ({ type, message }).
- size: `'sm' | 'md'` = `'md'` — Size of the radio controls.

## RadioListItem
Individual radio item with label, description, and content slots.
Usage: `<RadioListItem label={...} value="..." />`
- label (필수): `ReactNode` — Primary label for the radio item.
- value (필수): `string` — Value of this radio item.
- description: `ReactNode` — Secondary content displayed below the label.
- align: `'center' | 'start' | 'first-line'` = `'center'` — Vertical alignment of the start and end content against the label, pas
- isDisabled: `boolean` = `false` — Whether this individual radio item is disabled.
- startContent: `ReactNode` — Content to render after the radio circle, before the label.
- endContent: `ReactNode` — Content to render after the label.

## Switch
A toggle control for on/off states that take effect immediately.
Usage: `<Switch label="..." value={...} />`
- label (필수): `string` — Label text for the switch (always rendered for accessibility).
- value (필수): `boolean` — Whether the switch is on or off.
- onChange: `(checked: boolean, e: ChangeEvent<HTMLInputElement>) => void` — Callback fired when the switch state changes.
- changeAction: `(checked: boolean, e: ChangeEvent<HTMLInputElement>) => void | Promise<void>` — Async action fired after onChange.
- isLoading: `boolean` = `false` — Whether the switch is in a loading state, showing a spinner inside the
- isLabelHidden: `boolean` = `false` — Visually hides the label while keeping it accessible to screen readers
- description: `string` — Description text displayed below the label.
- isDisabled: `boolean` = `false` — Whether the switch is disabled.
- size: `'sm' | 'md'` = `'md'` — Size variant controlling track and thumb dimensions.
- htmlName: `string` — The HTML name attribute for the underlying checkbox input, useful for 
- disabledMessage: `string` — Explains why the switch is disabled.
- isOptional: `boolean` = `false` — Whether the field is optional.

## SegmentedControl
A segmented button group that allows users to make a single selection from a small set of mutually exclusive options.
Usage: `<SegmentedControl value="..." onChange={...} label="...">...</SegmentedControl>`
- value (필수): `string` — The currently selected value (controlled).
- onChange (필수): `(value: string) => void` — Callback fired when a segment is selected.
- label (필수): `string` — Accessible label for the radio group (used as aria-label, never render
- children (필수): `ReactNode` — SegmentedControlItem children.
- size: `'sm' | 'md' | 'lg'` = `'md'` — Size variant for the control.
- layout: `'hug' | 'fill'` = `'hug'` — Layout mode.
- isDisabled: `boolean` = `false` — Whether the entire control is disabled.
- disabledMessage: `string` — Explains why the control is disabled.

## SegmentedControlItem
Individual segment item rendering as a radio button within the segmented control.
Usage: `<SegmentedControlItem value="..." label="..." />`
- value (필수): `string` — Unique value for this segment, matched against the parent value.
- label (필수): `string` — Accessible label for this segment.
- isLabelHidden: `boolean` = `false` — Whether the label is visually hidden.
- icon: `ReactNode` — Icon element displayed before the label.
- isDisabled: `boolean` = `false` — Whether this individual item is disabled.

## TabList
TabList provides tab-style navigation for organizing content into categorized sections.
Usage: `<TabList value="..." onChange={...}>...</TabList>`
- value (필수): `string` — The currently selected tab value.
- onChange (필수): `(value: string) => void` — Callback fired when a tab is selected.
- children (필수): `ReactNode` — Tab and TabMenu items to render inside the strip.
- size: `'sm' | 'md' | 'lg'` = `'md'` — Size variant applied to all child tabs.
- layout: `'hug' | 'fill'` = `'hug'` — Layout mode for tab sizing.
- hasDivider: `boolean` = `false` — Whether to show a bottom border divider under the tab list.
- isFullBleed: `boolean` = `false` — Makes the tab strip escape its parent's container padding, extending t
- role: `AriaRole` — ARIA role for the strip.
- overflow: `'auto' | 'scroll' | 'visible'` = `'auto'` — What happens when the tabs are wider than the strip.

## Tab
Individual tab item that renders as a button or an anchor link, with selected-state styling and optional icons.
Usage: `<Tab value="..." label="..." />`
- value (필수): `string` — Unique value for this tab, matched against TabListContext.value.
- label (필수): `string` — Accessible label for this tab.
- isLabelHidden: `boolean` = `false` — Whether the label is visually hidden.
- href: `string` — URL to navigate to; when provided, the tab renders as an anchor elemen
- panelId: `string` — Id of the panel this tab controls, wired up as aria-controls where the
- icon: `ReactNode` — Icon element shown when the tab is not selected.
- selectedIcon: `ReactNode` — Icon element shown when the tab is selected; falls back to icon if not
- endContent: `ReactNode` — Content rendered after the label, such as a badge count or status dot.

## Table
Table displays structured data in rows and columns with consistent dimensionality.
Usage: `const columns = [ { key: 'name', header: 'Name', // A real link: keyboard, screen reader, and open-in-new-tab all work. renderCell: user => <Link href={`/users/${user.id}`}>{user.name}</Link>, }, {key: 'role', header: 'Role'}, ]; <Table data={users} columns={columns} idKey="id" hasHover />;`
- data: `T[]` — Array of data items to render as rows.
- columns: `TableColumn<T>[]` — Column definitions: each column has {key, header, width?, align?, rend
- idKey: `(keyof T & string) | ((item: T) => string | number)` — Canonical row identity: a property name projects valid strings and fin
- density: `'compact' | 'balanced' | 'spacious'` = `'balanced'` — Row density controlling cell padding and font size.
- dividers: `'rows' | 'columns' | 'grid' | 'none'` = `'rows'` — Divider style rendered between cells.
- isStriped: `boolean` = `false` — Stripes alternate rows (every other row, zebra striping): a background
- hasHover: `boolean` = `false` — Applies a hover highlight background to rows on pointer devices.
- verticalAlign: `'middle' | 'top' | 'bottom'` = `'middle'` — Vertical alignment for body row cells.
- textOverflow: `'wrap' | 'truncate'` = `'wrap'` — How cell text behaves when it exceeds the column width.
- virtualization: `TableVirtualizationCapability | TableVirtualizationCapability[]` — Geometry-only capability from useTableRowsVirtualization or useTableCo

## TableHeader
<thead> wrapper for children mode.
Usage: `<TableHeader>...</TableHeader>`
- children (필수): `ReactNode` — The <thead> rows.

## TableHeaderCell
<th> wrapper that reads TableContext to apply density padding, semibold weight, secondary text color, and divider borders when used inside Table.
- children: `ReactNode` — Header cell content.

## TableBody
<tbody> wrapper for children mode.
Usage: `<TableBody>...</TableBody>`
- children (필수): `ReactNode` — The <tbody> rows.

## TableRow
<tr> wrapper that reads TableContext to apply striped, hover, and divider styles when used inside Table.
Usage: `<TableRow>...</TableRow>`
- children (필수): `ReactNode` — Row cell elements.

## TableCell
<td> wrapper that reads TableContext to apply density padding, font size, and divider borders when used inside Table.
- children: `ReactNode` — Cell content.

## Pagination
Pagination lets users step through pages of content.
Usage: `<Pagination page={...} onChange={...} />`
- page (필수): `number` — Current page number (1-based).
- onChange (필수): `(page: number) => void` — Called when the page changes.
- changeAction: `(page: number) => void | Promise<void>` — Async action on page change.
- getPageHref: `(page: number, pageSize?: number) => string` — Returns the URL of a page.
- totalItems: `number` — Total number of items.
- totalPages: `number` — Total number of pages.
- hasMore: `boolean` — Whether more pages exist after the current one.
- pageSize: `number` = `10` — Number of items per page.
- pageSizeOptions: `number[]` — Available page size options.
- variant: `'pages' | 'count' | 'compact' | 'dots' | 'input' | 'none'` = `'pages'` — Visual variant controlling what appears between prev/next buttons.
- pageLabel: `string` — The noun rendered before the editable box in the 'input' variant, e.g
- hasFirstLast: `boolean` = `true for 'input'; false for 'compact'` — Whether to show first/last («/») double-chevron buttons flanking prev/

## Dialog
Dialog displays a modal overlay that blocks interaction with the page until the user responds.
Usage: `<Dialog isOpen={...} onOpenChange={...}>...</Dialog>`
- isOpen (필수): `boolean` — Whether the dialog is open.
- children (필수): `ReactNode` — Dialog content.
- width: `number | string` = `400` — Preferred width of the dialog in pixels or any CSS value.
- maxHeight: `number | string` = `'75dvh'` — Maximum height of the dialog.
- position: `DialogPosition` — Static position for the dialog; centered by default when omitted.
- variant: `'standard' | 'fullscreen'` = `'standard'` — Dialog variant: fullscreen expands to fill the entire viewport.
- purpose: `'required' | 'form' | 'info'` = `'info'` — Controls dismissal behavior: required disables Escape and backdrop cli
- padding: `0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10` — Internal padding of the dialog using the spacing scale step.
- isInline: `boolean` = `false` — Renders dialog content inline without the <dialog> element, backdrop, 

## DialogHeader
Use DialogHeader to give a dialog a labelled title area and optional close control.
Usage: `import {DialogHeader} from '@astryxdesign/core/Dialog'; <DialogHeader title="Delete file?" subtitle="This action cannot be undone." />;`
- title: `ReactNode` — Dialog title, rendered inside the focusable h2 (receives focus on open
- subtitle: `ReactNode` — Subtitle below the title.
- startContent: `ReactNode` — Content before the title (e.g., a back button).
- endContent: `ReactNode` — Content after the title, before close button.
- endContentEdgeCompensation: `'inline' | 'block' | 'all'` — Selects compensation axes for the end-content slot.
- hasDivider: `boolean` = `true` — Adds border at the bottom edge.

## Stepper
Steppers display progress through a sequence of logical and numbered steps.

## Step
Individual step within a Stepper.
Usage: `<Step step={...} label="..." />`
- step (필수): `number` — Zero-based index of this step.
- label (필수): `string` — Step label text.
- description: `string` — Optional description shown below the label for additional context.
- children: `ReactNode` — Content rendered below the label and description.
- status: `'accent' | 'success' | 'warning' | 'error'` — Semantic color for the step.
- indicator: `'auto' | 'number' | 'none' | ReactNode` = `'auto'` — What to show as the step indicator.
- isDisabled: `boolean` = `false` — Disables interaction and dims the step indicator and label.
- isOptional: `boolean` = `false` — Marks the step as optional, appending an "Optional" affordance after t
- endContent: `ReactNode` — Trailing content rendered at the end of the label row.
- density: `'compact' | 'balanced' | 'spacious'` — Controls vertical padding of the step.

## MetadataList
MetadataList displays key-value pairs for object attributes like quality, condition, and status, in a structured layout.
Usage: `<MetadataList>...</MetadataList>`
- children (필수): `ReactNode` — Metadata items (MetadataListItem components).
- columns: `'multi' | 'single' | number` = `'single'` — Column layout mode.
- label: `{ position?: 'start' | 'top', width?: number | string }` = `{ position: 'start' } (vertical single-column) / { position: 'top' } (multi-column or horizontal)` — Label display configuration.
- maxNumOfItems: `number` — Maximum items to show before collapsing with a show more/less toggle.
- orientation: `'vertical' | 'horizontal'` = `'vertical'` — Layout orientation.
- title: `ReactNode` — Optional title or heading above the list.

## MetadataListItem
A single labeled metadata value within a MetadataList.
Usage: `<MetadataListItem label="...">...</MetadataListItem>`
- children (필수): `ReactNode` — Content value for this metadata item.
- label (필수): `string` — Label text for this metadata item.
- icon: `ReactNode` — Icon rendered before the label text.

## List
A vertical collection of items with consistent spacing, dividers, and optional markers.
- children: `ReactNode` — List items (ListItem components).
- density: `'compact' | 'balanced' | 'spacious'` = `'balanced'` — Spacing density for items.
- hasDividers: `boolean` = `false` — Show dividers between items.
- animatedLayout: `AnimatedLayout` — The handle from useAnimatedLayout({containerRef}).
- reorderable: `Reorderable` — Makes the rows reorderable, with the object createReorderable({onReord
- edge: `'padded' | 'flush' | 'outset' | 'bleed'` = `'padded'` — Where each row's text, dividers, and hover and selection backgrounds s
- edgeCompensation: `'inline'` — Deprecated: use edge="outset", which this sets.
- header: `ReactNode` — Header content, associated with the list via aria-labelledby.
- listStyle: `'none' | 'disc' | 'decimal' | 'circle'` = `'none'` — List marker style.
- start: `number` = `1` — Starting number for ordered lists (listStyle='decimal').

## ListItem
List item with label, description, start/end content slots, and interactive patterns.
Usage: `<ListItem label={...} />`
- label (필수): `ReactNode` — Primary content.
- description: `ReactNode` — Secondary content below the label: a plain string shows on one line an
- startContent: `ReactNode` — Content rendered before the label area (e.g
- endContent: `ReactNode` — Content rendered after the label area (e.g
- onClick: `(e: MouseEvent) => void` — Click handler; enables the invisible button pattern.
- interactiveRef: `RefObject<HTMLElement | null>` — Ref to a nested control (e.g
- href: `string` — Link URL; enables the invisible anchor pattern.
- target: `string` — Link target attribute, only applicable when href is provided.
- rel: `string` — Link relationship tokens.
- align: `'center' | 'start' | 'first-line'` = `'center'` — Vertical alignment of the start and end content against the label, pas
- isDisabled: `boolean` = `false` — Disabled state; interactive rows stay keyboard-reachable, expose aria-

## Breadcrumbs
Breadcrumbs show a trail of links from the root to the current page.
Usage: `<Breadcrumbs>...</Breadcrumbs>`
- children (필수): `ReactNode` — BreadcrumbItem elements to render inside the breadcrumb trail.
- separator: `ReactNode` = `'/'` — Separator rendered between breadcrumb items.
- variant: `'default' | 'supporting'` = `'default'` — Visual variant: supporting is smaller with secondary text styling.
- label: `string` = `'Breadcrumb'` — Accessible label for the nav landmark (aria-label).

## BreadcrumbItem
BreadcrumbItem represents one destination, action, current location, or sibling-menu trigger inside a Breadcrumbs trail.
Usage: `<BreadcrumbItem>...</BreadcrumbItem>`
- children (필수): `ReactNode` — Label content for the breadcrumb item.
- href: `string` — URL the breadcrumb links to; omit for non-navigable items.
- onClick: `(e: MouseEvent) => void` — Click handler for the breadcrumb item.
- isCurrent: `boolean` — Marks this item as the current page, applying aria-current="page".
- startIcon: `ReactNode` — Icon rendered before the item label.
- menu: `DropdownMenuOption[] | ReactNode` — Menu opened when the item is activated, using the same item API as Dro
- menuSize: `'sm' | 'md' | 'lg'` — Size passed to the menu items.

## Toolbar
Toolbar is a horizontal bar with left, center, and right areas.

## Tooltip
A short text hint that appears on hover or focus, anchored to a trigger element.

## 내장 아이콘 이름 (Icon icon="이름", Button icon 등)
close, chevronDown, chevronLeft, chevronRight, chevronsLeft, chevronsRight, check, success, error, warning, info, calendar, clock, externalLink, menu, moreHorizontal, search, upload, arrowUp, arrowDown, arrowsUpDown, funnel, eyeSlash, viewColumns, copy, checkDouble, wrench, stop, microphone, drag
그 밖의 아이콘은 lucide-react 컴포넌트나 이모지를 쓴다.
