# MESSFLOW — UI/UX Design System & Screen Designs (Phase 03)

**Role:** Senior UI/UX Designer & Frontend Architect  
**Date:** 2026-12-05  
**Status:** Design & Component Library Complete — Pending User Approval Before Live Implementation

---

## 1. Visual Design System & Reusable Component Library

Built in [Primitives.tsx](file:///Users/sabbirmacbook/Documents/Mess%20meal%20khata%20/src/components/ui/Primitives.tsx) and [ResponsiveTable.tsx](file:///Users/sabbirmacbook/Documents/Mess%20meal%20khata%20/src/components/ui/ResponsiveTable.tsx):

| Component | Purpose | Key Design & Accessibility Guarantees |
|---|---|---|
| `Button` | Primary, Secondary, Danger, Ghost actions | `min-h-8 / 9 / 11` touch targets, loading spinner, focus ring |
| `Badge` | Semantic status (`teal`, `emerald`, `amber`, `rose`, `indigo`, `slate`) | Accessible contrast (`>= 4.5:1`), consistent `1px` border |
| `Card` & `StatCard` | Financial KPI tiles and section containers | Restrained `1px solid #E2E8F0` borders, no decorative gradients |
| `PageHeader` | Consistent page hierarchy (`H1` + subtitle + demo/status badge + actions) | Responsive stack on mobile, inline split on desktop |
| `CurrencyText` | BDT `paisa` display (`৳1,436.00`, `-৳5.60`) | `JetBrains Mono` + `tabular-nums`, optional semantic green/red |
| `ResponsiveTable` | Desktop `<table>` ↔ Mobile stacked cards | Zero horizontal overflow (`hidden md:block` / `md:hidden`) |
| `Tabs` | Section sub-navigation (`Accounting Rules`, `Sheets`, `Audit`) | `role="tablist"` & `aria-selected` |
| `AlertBanner` | Info, warning, error, success callouts | Clear icon + title + optional CTA |
| `Modal` & `ConfirmDialog` | Forms & destructive financial confirmations | Optional mandatory audit reason (`requireReason`) |
| `EmptyState` & `SkeletonRow` | Predictable zero-data & loading placeholders | Prevents layout shift |
| `FieldLabel` | Labels strictly outside inputs | Required asterisk, helper hint, inline error display |

---

## 2. Responsive Layout Architecture

### Desktop (`>= 1024px`)
- **Collapsible Sidebar (`240px` expanded ↔ `72px` icon rail):** Houses brand mark, collapse/expand button (`PanelLeftClose`/`PanelLeftOpen`), 11 navigation routes (`Dashboard`, `Daily Meals`, `Guest Meals`, `Expenses`, `Deposits`, `Central Fund`, `Members`, `Monthly Settlement`, `Monthly History`, `Reports`, `Settings`), and signed-in member role card.
- **Structured Top Navigation:** Month switcher (`< December 2026 >`), **Live Mill Rate Pill** (`Live Mill Rate: ৳100.00`), and explicit **`DEMO DATA · Preview Only`** badge.
- **Main Content Area:** Centered `max-w-[1360px]` container with clean page hierarchy.

### Mobile (`< 768px`)
- **Responsive Navigation:** Sticky 5-tab bottom bar (`Home`, `Meals`, `Expenses`, `Fund`, `More`) + slide-out drawer for secondary routes.
- **One-Handed Daily Meal Entry:** Replaces the wide matrix with a thumb-friendly date selector and per-member cards featuring `min-h-12` (`48px`) Breakfast/Lunch/Dinner toggles and `All`/`None` quick buttons.
- **Adapted Tables:** `ResponsiveTable` renders stacked key-value cards on small screens—**zero horizontal page overflow** (`overflow-x-hidden`).

---

## 3. Screen Inventory (All Marked `DEMO DATA`)

| Screen | Route | Implemented Prototype File |
|---|---|---|
| **Dashboard** | `/dashboard` | [DemoDashboardPage.tsx](file:///Users/sabbirmacbook/Documents/Mess%20meal%20khata%20/src/pages/demo/DemoDashboardPage.tsx) |
| **Daily Meals** | `/meals` | [DemoMealsPages.tsx](file:///Users/sabbirmacbook/Documents/Mess%20meal%20khata%20/src/pages/demo/DemoMealsPages.tsx) |
| **Guest Meals** | `/guests` | [DemoMealsPages.tsx](file:///Users/sabbirmacbook/Documents/Mess%20meal%20khata%20/src/pages/demo/DemoMealsPages.tsx) |
| **Expenses & Reimbursements** | `/expenses` | [DemoFinancePages.tsx](file:///Users/sabbirmacbook/Documents/Mess%20meal%20khata%20/src/pages/demo/DemoFinancePages.tsx) |
| **Deposits** | `/deposits` | [DemoFinancePages.tsx](file:///Users/sabbirmacbook/Documents/Mess%20meal%20khata%20/src/pages/demo/DemoFinancePages.tsx) |
| **Central Fund** | `/fund` | [DemoFinancePages.tsx](file:///Users/sabbirmacbook/Documents/Mess%20meal%20khata%20/src/pages/demo/DemoFinancePages.tsx) |
| **Members** | `/members` | [MembersPage.tsx](file:///Users/sabbirmacbook/Documents/Mess%20meal%20khata%20/src/pages/MembersPage.tsx) |
| **Reports** | `/reports` | [DemoClosingAndReportsPages.tsx](file:///Users/sabbirmacbook/Documents/Mess%20meal%20khata%20/src/pages/demo/DemoClosingAndReportsPages.tsx) |
| **Monthly Settlement** | `/settlements` | [DemoClosingAndReportsPages.tsx](file:///Users/sabbirmacbook/Documents/Mess%20meal%20khata%20/src/pages/demo/DemoClosingAndReportsPages.tsx) |
| **Monthly History** | `/history` | [DemoClosingAndReportsPages.tsx](file:///Users/sabbirmacbook/Documents/Mess%20meal%20khata%20/src/pages/demo/DemoClosingAndReportsPages.tsx) |
| **Settings** | `/settings` | [DemoClosingAndReportsPages.tsx](file:///Users/sabbirmacbook/Documents/Mess%20meal%20khata%20/src/pages/demo/DemoClosingAndReportsPages.tsx) |

> **Boundary Note:** All Phase 03 prototypes run strictly against static in-memory demo data (`demoSampleData.ts`) and do not connect real financial records or mutate the database.
