# Midad Design System & UI/UX Guidelines (Fluent 2)

## Provenance & Design Language
The design system combines Swiss minimalism with **Microsoft Fluent 2** design principles and research from the `ui-ux-pro-max` upstream repository.

## Design Pillars
- **Mobile-First Responsiveness**: Optimized for touch ergonomics (`touch-action: manipulation`, `44px+` touch targets), edge-to-edge mobile scaling, and collapsible sidebar navigation.
- **Fluent 2 Color Palette**: Cool neutral background (`60%`), structured card surfaces (`30%`), and cloud blue primary highlights (`10%`). Fully supports light and dark themes via semantic CSS variables in `apps/web/src/app/globals.css`.
- **Typography Hierarchy**:
  - Arabic Quranic Text: Noto Naskh Arabic / Amiri with relaxed line height (`2.25`).
  - Interface Text: IBM Plex Sans Arabic / system sans-serif.
  - Tabular Numbers: `tabular-nums` for structured data and metrics.
- **Single-Elevation Cards & Acrylic Surfaces**: Clean border-defined surfaces with subtle shadows and backdrop blur (`backdrop-blur-md bg-card/90`) for sticky headers and overlays.
- **Bilingual RTL / LTR Resilience**: Locale-prefixed routes (`/ar/*`, `/en/*`) with document-level `dir` control and logical CSS properties (`margin-inline`, `padding-inline`).
- **Accessibility & Quality Gates**: Visible focus rings (`ring-2 ring-ring offset-2`), accessible button labels, keyboard navigation, and reduced-motion support.
