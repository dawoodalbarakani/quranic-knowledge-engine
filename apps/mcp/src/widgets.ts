import type { McpResourceDefinition } from './types.js';

export const WIDGET_URIS = {
  quranReader: 'ui://midad/quran-reader',
  searchExplorer: 'ui://midad/search-explorer',
  patternCollection: 'ui://midad/pattern-collection',
  adminConsole: 'ui://midad/admin-console'
} as const;

export const SKYBRIDGE_MIME = 'text/html+skybridge';

export const WIDGET_RESOURCES: McpResourceDefinition[] = [
  {
    uri: WIDGET_URIS.quranReader,
    name: 'Midad Quran Reader & Word Analysis Widget',
    description: 'Interactive RTL Uthmani ayah viewer and word inspector for OpenAI Apps SDK (ChatGPT).',
    mimeType: SKYBRIDGE_MIME,
    _meta: { 'openai/widgetPrefersBorder': true, 'openai/widgetAccessible': true }
  },
  {
    uri: WIDGET_URIS.searchExplorer,
    name: 'Midad Quran Search Explorer Widget',
    description: 'Exact-count search results explorer with safe Arabic highlights and reader links.',
    mimeType: SKYBRIDGE_MIME,
    _meta: { 'openai/widgetPrefersBorder': true, 'openai/widgetAccessible': true }
  },
  {
    uri: WIDGET_URIS.patternCollection,
    name: 'Midad Pattern Collection Widget',
    description: 'Pattern collection summary and matched ayah cards with follow-up analysis actions.',
    mimeType: SKYBRIDGE_MIME,
    _meta: { 'openai/widgetPrefersBorder': true, 'openai/widgetAccessible': true }
  },
  {
    uri: WIDGET_URIS.adminConsole,
    name: 'Midad Admin Governance & Confirmation Widget',
    description: 'Preview and approve/cancel confirmation challenges and inspect MCP governance status.',
    mimeType: SKYBRIDGE_MIME,
    _meta: { 'openai/widgetPrefersBorder': true, 'openai/widgetAccessible': true }
  }
];

function wrapSkybridgeHtml(title: string, scriptBody: string): string {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
  <style>
    :root { --bg: #ffffff; --surface: #f5f7fb; --border: #dbe2ec; --fg: #182230; --muted: #5a6678; --primary: #0f6cbd; --primary-fg: #ffffff; --ok: #0e7a43; --warn: #9a5b00; --err: #b42318; }
    @media (prefers-color-scheme: dark) {
      :root { --bg: #111827; --surface: #1f2937; --border: #334155; --fg: #f3f4f6; --muted: #9ca3af; --primary: #4ea1ff; --primary-fg: #0b1220; --ok: #34d399; --warn: #fbbf24; --err: #f87171; }
    }
    html[data-theme="dark"] { --bg: #111827; --surface: #1f2937; --border: #334155; --fg: #f3f4f6; --muted: #9ca3af; --primary: #4ea1ff; --primary-fg: #0b1220; --ok: #34d399; --warn: #fbbf24; --err: #f87171; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 14px; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; background: var(--bg); color: var(--fg); font-size: 13px; line-height: 1.5; }
    .head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding-bottom: 10px; border-bottom: 1px solid var(--border); margin-bottom: 12px; }
    .head h2 { margin: 0; font-size: 15px; font-weight: 600; }
    .meta { font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums; }
    .list { display: grid; gap: 8px; }
    .card { border: 1px solid var(--border); background: var(--surface); border-radius: 8px; padding: 10px 12px; }
    .quran { font-family: 'Noto Naskh Arabic', 'Amiri', 'Traditional Arabic', serif; font-size: 21px; line-height: 2; }
    .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    .actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
    button { border: 1px solid var(--border); background: var(--bg); color: var(--fg); border-radius: 6px; padding: 6px 12px; font-size: 12px; font-weight: 500; cursor: pointer; }
    button.primary { background: var(--primary); color: var(--primary-fg); border-color: var(--primary); }
    button.danger { color: var(--err); border-color: var(--err); }
    button:disabled { opacity: 0.55; cursor: not-allowed; }
    pre { margin: 6px 0 0; padding: 8px; border-radius: 6px; background: var(--bg); border: 1px solid var(--border); font-size: 11px; overflow: auto; direction: ltr; text-align: left; }
    .empty { color: var(--muted); padding: 14px; text-align: center; border: 1px dashed var(--border); border-radius: 8px; }
    .tag { font-family: ui-monospace, monospace; font-size: 11px; color: var(--primary); direction: ltr; }
    .status-ok { color: var(--ok); }
    .status-warn { color: var(--warn); }
    .status-err { color: var(--err); }
    .word-btn { padding: 2px 6px; border: 1px solid transparent; border-radius: 6px; background: transparent; font-family: 'Noto Naskh Arabic', serif; font-size: 21px; }
    .word-btn:hover { border-color: var(--primary); background: var(--bg); }
  </style>
</head>
<body>
  <div id="root"></div>
  <script>
  (function () {
    const oa = window.openai || {};
    if (oa.theme === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
    const root = document.getElementById('root');
    const data = oa.toolOutput || {};
    function el(tag, attrs, children) {
      const node = document.createElement(tag);
      if (attrs) {
        for (const [k, v] of Object.entries(attrs)) {
          if (v === undefined || v === null) continue;
          if (k === 'class') node.className = String(v);
          else if (k === 'text') node.textContent = String(v);
          else if (k === 'onclick' && typeof v === 'function') node.addEventListener('click', v);
          else node.setAttribute(k, String(v));
        }
      }
      if (Array.isArray(children)) children.forEach(c => { if (c) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
      return node;
    }
    function callTool(name, args) {
      if (oa.callTool) return oa.callTool(name, args || {});
      return Promise.resolve(null);
    }
    function followUp(prompt) {
      if (oa.sendFollowUpMessage) return oa.sendFollowUpMessage({ prompt });
    }
    function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
    ${scriptBody}
  })();
  </script>
</body>
</html>`;
}

export function renderWidgetHtml(uri: string): string | null {
  switch (uri) {
    case WIDGET_URIS.quranReader:
      return wrapSkybridgeHtml(
        'Midad Quran Reader',
        `
        clear(root);
        const verses = Array.isArray(data.verses) ? data.verses : (data.verse ? [data.verse] : []);
        const surahs = Array.isArray(data.surahs) ? data.surahs : [];
        const title = data.surahNameAr ? ('سورة ' + data.surahNameAr) : (surahs.length ? 'فهرس السور القرآنية' : 'قارئ مِداد القرآني');
        root.appendChild(el('div', { class: 'head' }, [
          el('h2', { text: title }),
          el('span', { class: 'meta', text: verses.length ? (verses.length + ' آية') : (surahs.length ? (surahs.length + ' سورة') : '') })
        ]));
        if (verses.length > 0) {
          const list = el('div', { class: 'list' });
          verses.forEach(v => {
            const card = el('div', { class: 'card' });
            const qWrap = el('div', { class: 'quran' });
            const tokens = String(v.text_original || '').split(/\\s+/).filter(Boolean);
            tokens.forEach((tok, idx) => {
              qWrap.appendChild(el('button', {
                class: 'word-btn',
                text: tok,
                title: 'تحليل الكلمة أو البحث عنها',
                onclick: () => followUp('ابحث عن كل مواضع الكلمة القرآنية: ' + tok + ' واذكر تحليلها إن كان موثقاً.')
              }));
              if (idx < tokens.length - 1) qWrap.appendChild(document.createTextNode(' '));
            });
            card.appendChild(qWrap);
            const metaRow = el('div', { class: 'row meta', style: 'margin-top:6px;' }, [
              el('span', { text: 'سورة ' + (v.surah_name_ar || v.surah_number) + ' · آية ' + v.ayah_number }),
              el('button', {
                text: 'نسخ الإشارة',
                onclick: () => navigator.clipboard && navigator.clipboard.writeText(v.surah_number + ':' + v.ayah_number)
              })
            ]);
            card.appendChild(metaRow);
            list.appendChild(card);
          });
          root.appendChild(list);
        } else if (surahs.length > 0) {
          const grid = el('div', { class: 'list' });
          surahs.slice(0, 30).forEach(s => {
            grid.appendChild(el('div', { class: 'card row' }, [
              el('span', { text: s.number + '. ' + s.nameAr + ' (' + s.nameEn + ')' }),
              el('button', {
                text: 'عرض أول الآيات',
                onclick: () => callTool('quran_get_ayah', { surah: s.number, startAyah: 1, endAyah: 3 })
              })
            ]));
          });
          root.appendChild(grid);
        } else {
          root.appendChild(el('div', { class: 'empty', text: 'لا توجد آيات مستوردة حالياً لهذه القراءة.' }));
        }
        `
      );

    case WIDGET_URIS.searchExplorer:
      return wrapSkybridgeHtml(
        'Midad Search Explorer',
        `
        clear(root);
        const results = Array.isArray(data.results) ? data.results : [];
        const total = Number(data.total || results.length || 0);
        root.appendChild(el('div', { class: 'head' }, [
          el('h2', { text: 'نتائج البحث القرآني' }),
          el('span', { class: 'meta', text: 'الإجمالي: ' + total })
        ]));
        if (!results.length) {
          root.appendChild(el('div', { class: 'empty', text: 'لم يتم العثور على نتائج مطابقة.' }));
        } else {
          const list = el('div', { class: 'list' });
          results.forEach(r => {
            const ref = (r.surah_number || '?') + ':' + (r.ayah_number || '?');
            list.appendChild(el('div', { class: 'card' }, [
              el('div', { class: 'quran', text: r.text_original || r.matched_text || '' }),
              el('div', { class: 'row meta', style: 'margin-top:6px;' }, [
                el('span', { text: (r.surah_name_ar ? 'سورة ' + r.surah_name_ar : 'آية') + ' · ' + ref }),
                el('button', {
                  text: 'تحليل السياق',
                  onclick: () => followUp('اعرض الآية ' + ref + ' مع سياقها القريب.')
                })
              ])
            ]));
          });
          root.appendChild(list);
        }
        `
      );

    case WIDGET_URIS.patternCollection:
      return wrapSkybridgeHtml(
        'Midad Pattern Collections',
        `
        clear(root);
        const collection = data.collection || null;
        const verses = Array.isArray(data.verses) ? data.verses : [];
        const collections = Array.isArray(data.collections) ? data.collections : [];
        root.appendChild(el('div', { class: 'head' }, [
          el('h2', { text: collection ? collection.title_ar : 'مجموعات الأنماط القرآنية' }),
          el('span', { class: 'meta', text: collection ? (verses.length + ' موضع') : (collections.length + ' مجموعة') })
        ]));
        if (collection) {
          root.appendChild(el('div', { class: 'card', style: 'margin-bottom:10px;' }, [
            el('div', { class: 'quran', text: collection.pattern_original || '' }),
            el('div', { class: 'meta', text: (collection.collection_kind || '') + ' · ' + (collection.review_status || '') })
          ]));
          const list = el('div', { class: 'list' });
          verses.slice(0, 20).forEach(v => {
            list.appendChild(el('div', { class: 'card' }, [
              el('div', { class: 'quran', text: v.match_excerpt || v.text_original || '' }),
              el('div', { class: 'meta', text: (v.surah_number || '') + ':' + (v.ayah_number || '') })
            ]));
          });
          root.appendChild(list);
        } else if (collections.length) {
          const list = el('div', { class: 'list' });
          collections.forEach(c => {
            list.appendChild(el('div', { class: 'card row' }, [
              el('div', {}, [
                el('div', { text: c.title_ar || c.slug }),
                el('div', { class: 'meta', text: (c.pattern_original || '') + ' · ' + Number(c.verse_count || 0) + ' آية · ' + (c.review_status || '') })
              ]),
              el('button', {
                text: 'فتح المجموعة',
                onclick: () => callTool('collections_get', { id: c.id })
              })
            ]));
          });
          root.appendChild(list);
        } else {
          root.appendChild(el('div', { class: 'empty', text: 'لا توجد مجموعات أنماط متاحة حالياً.' }));
        }
        `
      );

    case WIDGET_URIS.adminConsole:
      return wrapSkybridgeHtml(
        'Midad Admin Console',
        `
        clear(root);
        const pending = data.confirmationRequired === true;
        const msgBox = el('div', { class: 'card' });
        root.appendChild(el('div', { class: 'head' }, [
          el('h2', { text: pending ? 'تأكيد إجراء إداري حساس' : 'حالة إدارة خادم مِداد MCP' }),
          el('span', { class: 'meta ' + (pending ? 'status-warn' : 'status-ok'), text: pending ? 'بانتظار التأكيد' : 'نشط' })
        ]));
        if (pending && data.preview) {
          msgBox.appendChild(el('div', { text: data.preview.summary || 'راجع تفاصيل التغيير قبل التنفيذ.' }));
          if (data.confirmationId) {
            msgBox.appendChild(el('div', { class: 'tag', text: 'ID: ' + data.confirmationId }));
          }
          msgBox.appendChild(el('pre', { text: JSON.stringify({ before: data.preview.before, after: data.preview.after, warnings: data.preview.warnings }, null, 2) }));
          const actions = el('div', { class: 'actions' });
          const statusLine = el('div', { class: 'meta' });
          const approveBtn = el('button', {
            class: 'primary',
            text: 'اعتماد وتنفيذ',
            onclick: async () => {
              approveBtn.disabled = true;
              statusLine.textContent = 'جارٍ التنفيذ…';
              await callTool('mcp_resolve_confirmation', { id: data.confirmationId, decision: 'approve' });
              statusLine.textContent = 'تم إرسال قرار الاعتماد.';
            }
          });
          const cancelBtn = el('button', {
            class: 'danger',
            text: 'إلغاء الإجراء',
            onclick: async () => {
              cancelBtn.disabled = true;
              await callTool('mcp_resolve_confirmation', { id: data.confirmationId, decision: 'cancel' });
              statusLine.textContent = 'تم الإلغاء.';
            }
          });
          actions.appendChild(approveBtn);
          actions.appendChild(cancelBtn);
          msgBox.appendChild(actions);
          msgBox.appendChild(statusLine);
          root.appendChild(msgBox);
        } else {
          msgBox.appendChild(el('pre', { text: JSON.stringify(data, null, 2) }));
          root.appendChild(msgBox);
        }
        `
      );

    default:
      return null;
  }
}
