# Design System

Premium international enterprise software: calm, precise, information-dense without crowding.
Light mode is the default; dark mode is optional.

## Principles

1. **Data first.** Tables, figures and statuses are the product; decoration never competes with them.
2. **One way to do each thing.** The same button, table, form and status chip everywhere.
3. **Quiet confidence.** Deep navy, white, one blue accent; colour is used for meaning (status, budget
   health), not decoration.
4. **Restraint.** Small radii (6–8 px), thin borders, subtle shadows only on overlays, motion under
   200 ms and only to explain a change.

## Colour tokens

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--bg` | `#F7F8FA` | `#0B1220` | App background |
| `--surface` | `#FFFFFF` | `#111A2B` | Cards, tables, panels |
| `--surface-2` | `#F1F3F7` | `#16213A` | Table headers, inputs, hover |
| `--border` | `#E3E7EE` | `#22304B` | Dividers, inputs |
| `--ink` | `#0E1B33` | `#E6EBF5` | Primary text (deep navy) |
| `--ink-2` | `#4A5874` | `#A3AFC6` | Secondary text |
| `--ink-3` | `#7A869E` | `#6F7D98` | Hints, placeholders |
| `--nav` | `#0B1F3F` | `#08101F` | Sidebar background |
| `--accent` | `#1F5EDB` | `#4C82F0` | Primary actions, links, focus |
| `--accent-soft` | `#E8EFFD` | `#162A52` | Selected rows, soft buttons |
| `--success` | `#13804B` | `#3CC37E` | Approved, paid, within budget |
| `--warning` | `#B26A00` | `#E3A33B` | Pending, nearing limit |
| `--danger` | `#C22B2B` | `#EF6262` | Rejected, overdue, over budget |
| `--info` | `#2B6CB0` | `#5B9BE0` | Informational |

Charts use a fixed, colour-blind-safe sequence based on navy, blue, teal, amber and slate, with
status colours reserved for status.

## Typography

- **Inter** (variable, self-hosted) for the interface; tabular figures (`font-variant-numeric:
  tabular-nums`) for every amount and table number.
- Noto Sans Thaana available for Dhivehi content.
- Scale: 12 / 13 (table and dense UI) / 14 (body) / 16 / 20 / 24 / 30 px. Page titles 24 px
  semibold; section titles 16 px semibold.
- Amounts are right-aligned with the currency code shown (e.g. `MVR 12,450.00`).

## Spacing and layout

- 4 px base grid (4, 8, 12, 16, 20, 24, 32, 40).
- App shell: 248 px sidebar (collapsible to 64 px), 56 px header, content max width 1440 px with
  24 px padding.
- Page anatomy: breadcrumbs → title + description → primary actions (top right) → filters bar →
  content.

## Components (built in Phase 1)

Button (primary, secondary, ghost, danger; sizes sm/md), IconButton, Input, Textarea, Select,
Combobox (searchable), DatePicker, MoneyInput (currency-aware, no floats), Checkbox, Radio, Switch,
FormField (label, hint, error), FormSection, DataTable (sorting, filters, column visibility,
pagination, row selection, sticky header, empty and loading states), StatusBadge (one mapping from
status to colour and label for every document type), Card, StatCard (KPI with trend), Tabs,
Breadcrumbs, PageHeader, Dialog, ConfirmDialog (typed confirmation for destructive actions), Drawer,
Toast, Tooltip, Timeline (request history), Avatar, EmptyState, Skeleton, ProgressBar (budget
usage with warn/over states), Sidebar, Header, OrgSwitcher, CommandSearch (global search),
NotificationBell.

Every component meets WCAG 2.1 AA: visible focus ring, keyboard support, labels on inputs, contrast
≥ 4.5:1 for text.

## Status language

One label set across the product, for example: Draft (slate), Submitted / Under review (blue),
Awaiting approval (amber), Changes requested (amber outline), Approved (green), Rejected (red),
Cancelled (slate outline), Overdue (red), Partially paid / Partially received (blue outline).

## Council Edition marker

Council internal records show a small navy outline badge **"Internal record"** with a tooltip
"Official processing is done in VIYA". VIYA reference fields appear only for council organisations.
