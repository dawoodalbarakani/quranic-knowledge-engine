const VERSE_SEARCH = 'quran-script/uthmani-simple-ayah-by-ayah/uthmani-simple.json.zip';
const VERSE_DISPLAY = 'quran-script/uthmani-ayah-by-ayah/uthmani.json.zip';
const WORD_SEARCH = 'quran-script/uthmani-simple-word-by-word/uthmani-simple.json.zip';
const WORD_DISPLAY = 'quran-script/uthmani-word-by-word/uthmani.json.zip';
const SURAH_METADATA = 'quran-metadata/surah-names/quran-metadata-surah-name.json.zip';

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function filters(request, alias, words = false) {
  const clauses = [];
  const values = [];
  const bind = (value) => { values.push(value); return '$' + values.length; };
  const query = request.searchQuery;
  if (request.mode === 'word' && !words) {
    clauses.push(alias + '.text_search ~* ' + bind('(^|\\s)' + escapeRegex(query) + '(\\s|$)'));
  } else if (request.mode === 'exact' || request.mode === 'word') {
    clauses.push(alias + '.text_search = ' + bind(query));
  } else {
    const escaped = query.replace(/[\\%_]/gu, '\\$&');
    clauses.push(alias + '.text_search ILIKE ' + bind('%' + escaped + '%') + " ESCAPE '\\'");
  }
  if (request.surah !== null) clauses.push(alias + '.surah_number = ' + bind(request.surah));
  if (request.fromAyah !== null) clauses.push(alias + '.ayah_number >= ' + bind(request.fromAyah));
  if (request.toAyah !== null) clauses.push(alias + '.ayah_number <= ' + bind(request.toAyah));
  return { where: clauses.join(' AND '), values, bind };
}

export function qulVerseSearchSql(request) {
  const f = filters(request, 's');
  const countValues = [...f.values];
  const limit = f.bind(request.limit);
  const offset = f.bind(request.offset);
  const source = `FROM qke_qul_records s
    JOIN qke_qul_datasets sd ON sd.dataset_key=s.dataset_key AND sd.imported=true
      AND sd.resource_path='${VERSE_SEARCH}'
    JOIN qke_qul_records d ON d.record_kind='verse_text'
      AND d.dataset_key=(SELECT dataset_key FROM qke_qul_datasets WHERE resource_path='${VERSE_DISPLAY}' AND imported=true)
      AND d.surah_number=s.surah_number AND d.ayah_number=s.ayah_number
    WHERE s.record_kind='verse_text' AND s.text_search IS NOT NULL AND ${f.where}`;
  return {
    countText: `SELECT COUNT(*)::int AS total ${source}`,
    text: `SELECT s.record_key AS source_record_key,s.surah_number,s.ayah_number,d.text_original
      ${source} ORDER BY s.surah_number,s.ayah_number LIMIT ${limit} OFFSET ${offset}`,
    countValues, values: [...f.values]
  };
}

export function qulWordSearchSql(request) {
  const f = filters(request, 's', true);
  const countValues = [...f.values];
  const limit = f.bind(request.limit);
  const offset = f.bind(request.offset);
  const source = `FROM qke_qul_records s
    JOIN qke_qul_datasets sd ON sd.dataset_key=s.dataset_key AND sd.imported=true
      AND sd.resource_path='${WORD_SEARCH}'
    JOIN qke_qul_records d ON d.record_kind='word_text'
      AND d.dataset_key=(SELECT dataset_key FROM qke_qul_datasets WHERE resource_path='${WORD_DISPLAY}' AND imported=true)
      AND d.surah_number=s.surah_number AND d.ayah_number=s.ayah_number AND d.word_position=s.word_position
    WHERE s.record_kind='word_text' AND s.text_search IS NOT NULL
      AND s.text_search !~ '^[٠-٩0-9]+
  return {
    countText: `SELECT COUNT(*)::int AS total ${source}`,
    text: `SELECT s.record_key AS source_record_key,s.surah_number,s.ayah_number,s.word_position,d.text_original,NULL::text AS word_occurrence_id
      ${source} ORDER BY s.surah_number,s.ayah_number,s.word_position LIMIT ${limit} OFFSET ${offset}`,
    countValues: [...f.values], values: [...f.values, request.limit, request.offset]
  };
}

export function qulSurahIndexSql() {
  return {
    text: `SELECT surah_number,COUNT(*)::int AS indexed_ayahs
      FROM qke_qul_records
      WHERE record_kind='verse_text'
        AND dataset_key=(SELECT dataset_key FROM qke_qul_datasets
          WHERE resource_path='${VERSE_DISPLAY}' AND imported=true)
      GROUP BY surah_number ORDER BY surah_number`,
    values: []
  };
}

export function qulSurahVersesSql(surah) {
  return {
    text: `SELECT v.record_key AS source_record_key,v.surah_number,v.ayah_number,v.text_original
      FROM qke_qul_records v
      WHERE v.dataset_key=(SELECT dataset_key FROM qke_qul_datasets
        WHERE resource_path='${VERSE_DISPLAY}' AND imported=true)
        AND v.record_kind='verse_text' AND v.surah_number=$1
      ORDER BY v.ayah_number`,
    values: [surah]
  };
}

export function qulSurahWordsSql(surah, ayah = null) {
  const values = ayah === null ? [surah] : [surah, ayah];
  return {
    text: `SELECT w.record_key AS source_record_key,w.ayah_number,w.word_position,w.text_original,
        NULL::text AS word_occurrence_id,NULL::text AS canonical_occurrence_key
      FROM qke_qul_records w
      WHERE w.dataset_key=(SELECT dataset_key FROM qke_qul_datasets
        WHERE resource_path='${WORD_DISPLAY}' AND imported=true)
        AND w.record_kind='word_text' AND w.surah_number=$1
        AND w.text_original !~ '^[٠-٩0-9]+
        ${ayah === null ? '' : 'AND w.ayah_number=$2'}
      ORDER BY w.ayah_number,w.word_position`,
    values
  };
}

export function qulSurahMetadataSql(surah = null) {
  return {
    text: `SELECT (payload->>'id')::int AS number,
        payload->>'name_arabic' AS name_ar,
        payload->>'name_simple' AS name_en,
        payload->>'revelation_place' AS revelation,
        (payload->>'verses_count')::int AS ayah_count
      FROM qke_qul_records
      WHERE dataset_key=(SELECT dataset_key FROM qke_qul_datasets
        WHERE resource_path='${SURAH_METADATA}' AND imported=true)
        AND record_kind='surah_metadata'
        ${surah === null ? '' : 'AND record_key=$1'}
      ORDER BY (payload->>'id')::int`,
    values: surah === null ? [] : [String(surah)]
  };
}
 AND ${f.where}`;
  return {
    countText: `SELECT COUNT(*)::int AS total ${source}`,
    text: `SELECT s.record_key AS source_record_key,s.surah_number,s.ayah_number,s.word_position,d.text_original,NULL::text AS word_occurrence_id
      ${source} ORDER BY s.surah_number,s.ayah_number,s.word_position LIMIT ${limit} OFFSET ${offset}`,
    countValues: [...f.values], values: [...f.values, request.limit, request.offset]
  };
}

export function qulSurahIndexSql() {
  return {
    text: `SELECT surah_number,COUNT(*)::int AS indexed_ayahs
      FROM qke_qul_records
      WHERE record_kind='verse_text'
        AND dataset_key=(SELECT dataset_key FROM qke_qul_datasets
          WHERE resource_path='${VERSE_DISPLAY}' AND imported=true)
      GROUP BY surah_number ORDER BY surah_number`,
    values: []
  };
}

export function qulSurahVersesSql(surah) {
  return {
    text: `SELECT v.record_key AS source_record_key,v.surah_number,v.ayah_number,v.text_original
      FROM qke_qul_records v
      WHERE v.dataset_key=(SELECT dataset_key FROM qke_qul_datasets
        WHERE resource_path='${VERSE_DISPLAY}' AND imported=true)
        AND v.record_kind='verse_text' AND v.surah_number=$1
      ORDER BY v.ayah_number`,
    values: [surah]
  };
}

export function qulSurahWordsSql(surah, ayah = null) {
  const values = ayah === null ? [surah] : [surah, ayah];
  return {
    text: `SELECT w.record_key AS source_record_key,w.ayah_number,w.word_position,w.text_original,
        NULL::text AS word_occurrence_id,NULL::text AS canonical_occurrence_key
      FROM qke_qul_records w
      WHERE w.dataset_key=(SELECT dataset_key FROM qke_qul_datasets
        WHERE resource_path='${WORD_DISPLAY}' AND imported=true)
        AND w.record_kind='word_text' AND w.surah_number=$1
        ${ayah === null ? '' : 'AND w.ayah_number=$2'}
      ORDER BY w.ayah_number,w.word_position`,
    values
  };
}

export function qulSurahMetadataSql(surah = null) {
  return {
    text: `SELECT (payload->>'id')::int AS number,
        payload->>'name_arabic' AS name_ar,
        payload->>'name_simple' AS name_en,
        payload->>'revelation_place' AS revelation,
        (payload->>'verses_count')::int AS ayah_count
      FROM qke_qul_records
      WHERE dataset_key=(SELECT dataset_key FROM qke_qul_datasets
        WHERE resource_path='${SURAH_METADATA}' AND imported=true)
        AND record_kind='surah_metadata'
        ${surah === null ? '' : 'AND record_key=$1'}
      ORDER BY (payload->>'id')::int`,
    values: surah === null ? [] : [String(surah)]
  };
}

        ${ayah === null ? '' : 'AND w.ayah_number=$2'}
      ORDER BY w.ayah_number,w.word_position`,
    values
  };
}

export function qulSurahMetadataSql(surah = null) {
  return {
    text: `SELECT (payload->>'id')::int AS number,
        payload->>'name_arabic' AS name_ar,
        payload->>'name_simple' AS name_en,
        payload->>'revelation_place' AS revelation,
        (payload->>'verses_count')::int AS ayah_count
      FROM qke_qul_records
      WHERE dataset_key=(SELECT dataset_key FROM qke_qul_datasets
        WHERE resource_path='${SURAH_METADATA}' AND imported=true)
        AND record_kind='surah_metadata'
        ${surah === null ? '' : 'AND record_key=$1'}
      ORDER BY (payload->>'id')::int`,
    values: surah === null ? [] : [String(surah)]
  };
}
 AND ${f.where}`;
  return {
    countText: `SELECT COUNT(*)::int AS total ${source}`,
    text: `SELECT s.record_key AS source_record_key,s.surah_number,s.ayah_number,s.word_position,d.text_original,NULL::text AS word_occurrence_id
      ${source} ORDER BY s.surah_number,s.ayah_number,s.word_position LIMIT ${limit} OFFSET ${offset}`,
    countValues: [...f.values], values: [...f.values, request.limit, request.offset]
  };
}

export function qulSurahIndexSql() {
  return {
    text: `SELECT surah_number,COUNT(*)::int AS indexed_ayahs
      FROM qke_qul_records
      WHERE record_kind='verse_text'
        AND dataset_key=(SELECT dataset_key FROM qke_qul_datasets
          WHERE resource_path='${VERSE_DISPLAY}' AND imported=true)
      GROUP BY surah_number ORDER BY surah_number`,
    values: []
  };
}

export function qulSurahVersesSql(surah) {
  return {
    text: `SELECT v.record_key AS source_record_key,v.surah_number,v.ayah_number,v.text_original
      FROM qke_qul_records v
      WHERE v.dataset_key=(SELECT dataset_key FROM qke_qul_datasets
        WHERE resource_path='${VERSE_DISPLAY}' AND imported=true)
        AND v.record_kind='verse_text' AND v.surah_number=$1
      ORDER BY v.ayah_number`,
    values: [surah]
  };
}

export function qulSurahWordsSql(surah, ayah = null) {
  const values = ayah === null ? [surah] : [surah, ayah];
  return {
    text: `SELECT w.record_key AS source_record_key,w.ayah_number,w.word_position,w.text_original,
        NULL::text AS word_occurrence_id,NULL::text AS canonical_occurrence_key
      FROM qke_qul_records w
      WHERE w.dataset_key=(SELECT dataset_key FROM qke_qul_datasets
        WHERE resource_path='${WORD_DISPLAY}' AND imported=true)
        AND w.record_kind='word_text' AND w.surah_number=$1
        ${ayah === null ? '' : 'AND w.ayah_number=$2'}
      ORDER BY w.ayah_number,w.word_position`,
    values
  };
}

export function qulSurahMetadataSql(surah = null) {
  return {
    text: `SELECT (payload->>'id')::int AS number,
        payload->>'name_arabic' AS name_ar,
        payload->>'name_simple' AS name_en,
        payload->>'revelation_place' AS revelation,
        (payload->>'verses_count')::int AS ayah_count
      FROM qke_qul_records
      WHERE dataset_key=(SELECT dataset_key FROM qke_qul_datasets
        WHERE resource_path='${SURAH_METADATA}' AND imported=true)
        AND record_kind='surah_metadata'
        ${surah === null ? '' : 'AND record_key=$1'}
      ORDER BY (payload->>'id')::int`,
    values: surah === null ? [] : [String(surah)]
  };
}
