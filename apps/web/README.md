# QKE Web

Next.js App Router + TypeScript + next-intl + shadcn/ui (Tailwind CSS v4, Radix UI, Lucide). Locale-prefixed routes are `/ar/*` and `/en/*`; direction is set on the document root (`rtl` for Arabic and `ltr` for English). The UI uses semantic CSS variables, logical layout properties, keyboard-visible focus, and responsive layouts.

Set `NEXT_PUBLIC_QKE_API_URL` for browser-side search and `QKE_API_INTERNAL_URL` for server-side data fetching. No other UI component library is used.
