(function(){
  'use strict';
  const AR = window.AtlasRulers = window.AtlasRulers || { regimes: {}, order: [] };
  AR.parseEras = function(str){
    if (str === null || str === undefined) return null;
    if (!str) return [];
    return String(str).split('|').map(function(part){
      const bits = part.split(':');
      const name = bits[0];
      const vals = (bits[1] || '').split(',');
      return { n: name, s: Number(vals[0]), e: Number(vals[1]), u: vals[2] || '年' };
    });
  };
  AR.define = function(id, def){
    if (!def || !Array.isArray(def.reigns)) throw new Error('bad regime '+id);
    const reigns = def.reigns.map(function(r){
      return { name: r[0], personal: r[1] || '', title: r[2] || '', start: Number(r[3]), end: Number(r[4]), eras: AR.parseEras(r[5]) };
    }).sort(function(a,b){ return a.start - b.start; });
    const first = Math.min.apply(null, reigns.map(function(r){ return r.start; }));
    const last = Math.max.apply(null, reigns.map(function(r){ return r.end; }));
    const reg = Object.assign({}, def, {
      id: id,
      reigns: reigns,
      from: def.from !== undefined ? def.from : first,
      to: def.to !== undefined ? def.to : last
    });
    delete reg._reigns;
    AR.regimes[id] = reg;
    return reg;
  };
  AR.reignAt = function(reg, year){
    if (!reg) return null;
    let found = null;
    for (let i = 0; i < reg.reigns.length; i++){
      const r = reg.reigns[i];
      if (r.start <= year && year <= r.end){
        if (!found || r.start >= found.start) found = r;
      }
    }
    return found;
  };
  AR.eraAt = function(reg, reign, year){
    if (!reign || reign.eras === null) return { state: 'omitted' };
    const eras = reign.eras || [];
    let found = null;
    for (let i = 0; i < eras.length; i++){
      const e = eras[i];
      if (e.s <= year && year <= e.e){
        if (!found || e.s >= found.s) found = e;
      }
    }
    if (!found) return { state: eras.length ? 'omitted' : 'none' };
    return { state: 'era', era: found, ordinal: year - found.s + 1 };
  };
  AR.active = function(year){
    const list = [];
    for (const id in AR.regimes){
      const reg = AR.regimes[id];
      if (year < reg.from || year > reg.to) continue;
      const reign = AR.reignAt(reg, year);
      if (!reign) continue;
      list.push({ id: id, regime: reg, reign: reign, era: AR.eraAt(reg, reign, year) });
    }
    list.sort(function(a,b){
      const ar = a.regime.rank || 50, br = b.regime.rank || 50;
      if (ar !== br) return ar - br;
      return a.regime.from - b.regime.from;
    });
    return list;
  };
})();
