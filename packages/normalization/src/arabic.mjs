const DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/gu;
/** Search-only normalization. Never persist this over original Quran text. */
export function normalizeArabic(input, options = {}) {
 const {removeDiacritics=true,normalizeAlef=false,normalizeYa=false,joinVocativeYa=true,removeTatweel=true,collapseWhitespace=true}=options;
 let value=String(input??'').normalize('NFC');
 if(removeDiacritics)value=value.replace(DIACRITICS,'');
 if(removeTatweel)value=value.replace(/\u0640/gu,'');
 if(normalizeAlef)value=value.replace(/ءا/gu,'ا').replace(/[أإآٱء]/gu,'ا');
 if(normalizeYa)value=value.replace(/[ىئ]/gu,'ي');
 if(joinVocativeYa)value=value.replace(/يا\s+ايها/gu,'يايها');
 if(collapseWhitespace)value=value.replace(/\s+/gu,' ').trim();
 return value;
}
export function tokenizeArabic(input,options={}) {
 return normalizeArabic(input,options).split(/[\s،؛,:.!؟?()[\]{}]+/u).filter(Boolean);
}
