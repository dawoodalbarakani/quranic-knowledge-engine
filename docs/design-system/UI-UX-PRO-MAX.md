# QKE UI/UX Design System

## Provenance
Design direction researched with UI UX Pro Max upstream repository `https://github.com/nextlevelbuilder/ui-ux-pro-max-skill`, pinned commit `813772fca40395c162d07851e652ce9f01d1c0f1`. Preserve upstream license and attribution when redistributing its source or datasets. This document records the applied design decisions, not the complete upstream catalog.

## Product direction
- Product: Quranic knowledge and research platform.
- Style: Minimalism & Swiss Style, editorial reading surfaces, spacious layouts, restrained interaction.
- Density: comfortable; prioritize reading and research clarity over dashboard density.
- Palette: scholarly navy primary, warm paper-neutral background, muted surfaces, restrained brass/amber accent, clear blue links.
- Typography: Noto Naskh Arabic for Quranic/Arabic display text; Noto Sans Arabic and Inter/system sans for interface text. Provide platform fallbacks.
- Layout: consistent spacing scale, 1120px content maximum, clear grid, wide whitespace, responsive single-column mobile flow.
- Motion: subtle feedback only; honor reduced-motion preferences.

## Semantic theme
Colors are defined as semantic OKLCH CSS variables in `apps/web/src/app/globals.css`; do not hardcode palette values inside components. Light and dark semantic tokens are included.

## Components
shadcn/ui is the only application component system. Components live in `apps/web/src/components/ui` and are composed from Radix primitives, Tailwind CSS and Lucide icons. No competing component library.

## Localization and direction
- Locale-prefixed routes: `/ar/*`, `/en/*`.
- Root document `lang` and `dir` follow the locale.
- Use CSS logical properties and direction-aware flex/grid layouts.
- Keep identifiers, UUIDs and Latin metadata isolated with `dir=ltr` where needed.
- Test navigation, forms, tables, mixed Arabic/Latin strings and mobile navigation in both directions.

## UX quality gates
- Every control has an accessible label and real behavior.
- Keyboard focus remains visible.
- Search has loading, error and no-results states.
- No horizontal overflow at mobile widths.
- Contrast should be verified against rendered foreground/background pairs.
- Respect reduced-motion preferences.
- No fake actions, hover-only controls or icon-only actions without accessible names.
