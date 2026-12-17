/* Local, conservative quality helpers. No network, no dependencies. */
'use strict';
(function (root) {
  const small = {zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16,seventeen:17,eighteen:18,nineteen:19,twenty:20,thirty:30,forty:40,fifty:50,sixty:60,seventy:70,eighty:80,ninety:90};
  const tens = Object.keys(small).filter(k => small[k] >= 20).join('|');
  const ones = Object.keys(small).filter(k => small[k] > 0 && small[k] < 10).join('|');
  const smallWords = Object.keys(small).join('|');
  // Only unambiguous compound cardinal integers; avoid standalone "one",
  // decimals, years, ranges, ordinal words, and ambiguous long sequences.
  const under100 = '(?:(?:'+tens+')(?:[- ](?:'+ones+'))?|(?:'+smallWords+'))';
  const under1000 = '(?:(?:'+ones+') hundred(?: (?:and )?'+under100+')?|'+under100+')';
  const compound = new RegExp('\\b(?:'+under1000+' thousand(?: (?:and )?'+under1000+')?|(?:'+ones+') hundred(?: (?:and )?'+under100+')?|(?:'+tens+')[- ](?:'+ones+'))\\b','gi');
  function numericValue(phrase) {
    let total=0, current=0;
    for (const w of phrase.toLowerCase().split(/[ -]+/)) {
      if (w === 'and') continue;
      if (w === 'hundred') current *= 100;
      else if (w === 'thousand') { total += current * 1000; current=0; }
      else if (Object.hasOwn(small,w)) current += small[w];
      else return null;
    }
    return total+current;
  }
  function normalizeWords(text) {
    const changes=[];
    const translated=text.replace(compound, (match, offset, whole)=>{
      const before=whole.slice(0,offset), after=whole.slice(offset+match.length);
      // Do not partially modify a more complex number, fraction or an identifier.
      if (/\b(?:million|billion|trillion|point|minus|negative|hundred|thousand|and|half)\s*$/i.test(before) ||
          /^\s*(?:million|billion|trillion|point|hundred|thousand|half|and\s+(?:half|a half|a quarter)|[-–—/]\s*\w)\b/i.test(after) ||
          /[\w-]-$/.test(before) || /^-\w/.test(after)) return match;
      const value=numericValue(match);
      if(value===null) return match;
      changes.push({from:match,to:String(value)});
      return String(value);
    });
    return {text:translated,changes};
  }
  const glossary = [
    {source:/\bnoise floors?\b/i, bad:/噪音地板|噪声地板|噪音底板|噪声底板|噪音底/g, term:'噪声底', label:'noise floor'},
    {source:/\bnoise floors? failed\b/i, bad:/噪声底失灵了|噪声底失灵/g, term:'噪声底测试未通过', label:'noise floor failed'},
    {source:/\btemple[- ](?:mics?|microphones?)\b/i, bad:/寺庙(?:的)?(?:麦克风|话筒)|太阳穴(?:的)?(?:麦克风|话筒)|神殿(?:的)?麦克风/g, term:'镜腿麦克风', label:'temple mic'},
    {source:/\b(?:first[- ]pass yield|yield(?: rate)?)\b/i, bad:/收益率|产量率|收益/g, term:'良率', label:'yield'},
    {source:/\bANC\b/i, bad:/非国大|非洲人国民大会|非洲国民大会/g, term:'主动降噪（ANC）', label:'ANC'},
    {source:/\b(?:lower (?:spec(?:ification)?\.?\s*)?limit|LSL)\b/i, opposite:/\b(?:upper (?:spec(?:ification)?\.?\s*)?limit|USL)\b/i, bad:/较低(?:的)?(?:规格|规范)(?:上限|限制|限)|(?:下部|较低)(?:的)?规格上限|(?:规格|规范)上限/g, term:'规格下限', label:'LSL / lower spec limit'},
    {source:/\b(?:upper (?:spec(?:ification)?\.?\s*)?limit|USL)\b/i, opposite:/\b(?:lower (?:spec(?:ification)?\.?\s*)?limit|LSL)\b/i, bad:/较高(?:的)?(?:规格|规范)(?:下限|限制|限)|(?:规格|规范)下限/g, term:'规格上限', label:'USL / upper spec limit'}
  ];
  function applyGlossary(source, output, enabled) {
    if (!enabled) return {text:output,changes:[]};
    const changes=[];
    let text=output;
    for(const rule of glossary){
      if (!rule.source.test(source) || (rule.opposite && rule.opposite.test(source))) continue;
      text=text.replace(rule.bad, match=>{
        changes.push({from:match,to:rule.term,term:rule.label});
        return rule.term;
      });
    }
    return {text,changes};
  }
  // Compare Arabic-number multiset and some common measurement-unit pairs.
  // This intentionally flags uncertain matches rather than changing output.
  const numberPattern= /[+\-−]?(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+)(?:[eE][+\-]?\d+)?/g;
  const unitPattern=/^\s*(%|％|dBFS|dBA|dB|kHz|MHz|Hz|mV|kV|V|mA|A|mW|W|kPa|MPa|Pa|N\s*[·⋅.]\s*m|Nm|°\s*[CF]|℃|℉|mm|cm|km|mL|ml|kg|mg|ms|µs|μs|rpm|mmHg)(?![a-zA-Z])/i;
  const normalizeUnit = u => u.toLowerCase().replace(/\s/g,'').replace(/％/g,'%').replace(/℃/g,'°c').replace(/℉/g,'°f').replace(/[⋅.]/g,'·').replace(/μ/g,'µ').replace(/^nm$/,'n·m');
  function quantities(s){
    const normalized=s.normalize('NFKC').replace(/−/g,'-').replace(/℃/g,'°C').replace(/℉/g,'°F');
    return [...normalized.matchAll(numberPattern)].map(m=>{
      const n=m[0].replace(/,/g,'');
      const unit=normalized.slice(m.index+m[0].length).match(unitPattern);
      return {value:n.replace(/^\+/,'').replace(/^(-?)\./,'$10.'), unit:unit?normalizeUnit(unit[1]):''};
    });
  }
  function sameBag(a,b){ return a.slice().sort().join('\u0001')===b.slice().sort().join('\u0001'); }
  function review(source, translated){
    const a=quantities(source), b=quantities(translated), warnings=[];
    const sourceValues=a.map(x=>x.value),targetValues=b.map(x=>x.value);
    if(!sameBag(sourceValues,targetValues))
      warnings.push({type:'数字',message:'阿拉伯数字不一致（也可能是数字格式变化），请核对。',expected:sourceValues.join('、')||'无',actual:targetValues.join('、')||'无'});
    else if(sourceValues.join('、')!==targetValues.join('、'))
      warnings.push({type:'数字顺序',message:'数字出现顺序与原文不同（可能是正常语序变化），请核对参数对应关系。',expected:sourceValues.join('、'),actual:targetValues.join('、')});
    if (/\b(?:hundred|thousand|million|billion|trillion)\b/i.test(source)||normalizeWords(source).changes.length)
      warnings.push({type:'英文数字词',message:'此段仍含英文数字词，阿拉伯数字规则无法完整校验，请核对数量。'});
    const expected=a.filter(x=>x.unit).map(x=>x.value+' '+x.unit);
    const actual=b.filter(x=>x.unit).map(x=>x.value+' '+x.unit);
    if(!sameBag(expected,actual))
      warnings.push({type:'单位',message:'检测到数字与常见计量单位的组合不一致，请核对。',expected:expected.join('、')||'无',actual:actual.join('、')||'无'});
    const low=/\b(?:lower (?:spec(?:ification)?\.?\s*)?limit|LSL)\b/i.test(source);
    const high=/\b(?:upper (?:spec(?:ification)?\.?\s*)?limit|USL)\b/i.test(source);
    if(low&&!high&&/上限/.test(translated)) warnings.push({type:'规格',message:'原文含下限，但译文出现上限，请核对。'});
    if(high&&!low&&/下限/.test(translated)) warnings.push({type:'规格',message:'原文含上限，但译文出现下限，请核对。'});
    if(low&&high) warnings.push({type:'规格',message:'本句同时涉及上下限，需人工核对各自对应的数值。'});
    return warnings;
  }
  const MAX_SEGMENT=1000;
  function pieces(text) {
    const results=[];
    function pushPart(raw){
      if(!raw)return;
      if(!raw.trim()){results.push({kind:'literal',text:raw});return;}
      const leading=raw.match(/^\s*/)[0], trailing=raw.match(/\s*$/)[0];
      if(leading)results.push({kind:'literal',text:leading});
      let s=raw.trim();
      while(s.length>MAX_SEGMENT){
        let cut=s.lastIndexOf(' ',MAX_SEGMENT);
        if(cut<MAX_SEGMENT/2){
          cut=MAX_SEGMENT;
          // Avoid splitting surrogate pairs.
          if(/[\uD800-\uDBFF]/.test(s[cut-1]))cut--;
        }
        results.push({kind:'translate',text:s.slice(0,cut)});
        s=s.slice(cut);
        const gap=s.match(/^\s*/)[0];
        if(gap){results.push({kind:'literal',text:gap});s=s.slice(gap.length);}
      }
      if(s)results.push({kind:'translate',text:s});
      if(trailing)results.push({kind:'literal',text:trailing});
    }
    const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter('en',{granularity:'sentence'}):null;
    for(const line of text.split(/(\r\n|\r|\n)/)){
      if(!line)continue;
      if(/^[\r\n]+$/.test(line)){results.push({kind:'literal',text:line});continue;}
      const segments=segmenter?[...segmenter.segment(line)].map(x=>x.segment):line.split(/(?<=[.!?])(?=\s)/);
      segments.forEach(pushPart);
    }
    return results;
  }
  const api={normalizeWords,applyGlossary,review,pieces};
  root.Quality=api;
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof self==='object'?self:globalThis);
