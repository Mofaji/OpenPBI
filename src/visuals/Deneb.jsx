'use client';
// Deneb: the report's own Vega or Vega-Lite drawing. It runs through Vega's interpreter, so text in a report is never run as code, and it cannot load anything.
import { useEffect, useRef, useState } from 'react';
import { expressionFunction, Error as quiet, parse, View } from 'vega';
import { expressionInterpreter } from 'vega-interpreter';
import { compile } from 'vega-lite';
import { display, pick } from './style.js';

let palette = [];
expressionFunction('pbiColor', (which, percent = 0) => { const hex = typeof which === 'number' ? palette[which % palette.length] : which, to = percent > 0 ? 255 : 0; return /^#[0-9a-f]{6}$/i.test(hex) && percent ? '#' + [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).map(c => Math.round(c + (to - c) * Math.abs(percent)).toString(16).padStart(2, '0')).join('') : hex; });
expressionFunction('pbiFormat', (value, format) => display(value, { format, units: 1 }));
expressionFunction('pbiFormatAutoUnit', (value, format) => display(value, { format, early: true }));
// ponytail: a click inside a Deneb drawing does not filter other visuals yet. The drawing itself still works.
for (const name of ['pbiCrossFilterApply', 'pbiCrossFilterClear']) expressionFunction(name, () => null);
const nothing = { load: () => Promise.reject(new Error('blocked')), sanitize: () => Promise.reject(new Error('blocked')), http: () => Promise.reject(new Error('blocked')), file: () => Promise.reject(new Error('blocked')) };
const json = text => { try { return JSON.parse(text || '{}'); } catch { return JSON.parse(text.replace(/("(?:[^"\\]|\\.)*")|\/\/.*|\/\*[\s\S]*?\*\//g, '$1').replace(/,\s*([}\]])/g, '$1')); } };

export default function Deneb({ o, data, theme, area, alt }) {
  const element = useRef(null), [problem, setProblem] = useState('');
  useEffect(() => {
    let view;
    try {
      palette = theme.dataColors;
      const s = pick(o.vega), config = json(s.jsonConfig), rows = data.rows.map((r, i) => ({ __row__: i, __selected__: 'neutral', ...Object.fromEntries(data.fields.flatMap((f, k) => [[f.label, f.type === 'dateTime' && r['p' + k] ? new Date(r['p' + k]) : r['p' + k]], [f.label + '__formatted', r['t' + k]]])) }));
      let spec = json(s.jsonSpec);
      const signals = [{ name: 'pbiContainerWidth', value: area.width }, { name: 'pbiContainerHeight', value: area.height }, { name: 'pbiContainer', value: { width: area.width, height: area.height, scrollWidth: area.width, scrollHeight: area.height, scrollTop: 0, scrollLeft: 0 } }];
      if (s.provider === 'vegaLite') spec = compile({ width: area.width, height: area.height, autosize: { type: 'fit', contains: 'padding' }, ...spec }, { config }).spec;
      spec.signals = [...signals, ...(spec.signals ?? [])];
      const own = spec.data?.find(d => d.name === 'dataset');
      spec.data = [{ ...own, name: 'dataset', values: rows, url: undefined, source: undefined }, ...(spec.data ?? []).filter(d => d !== own)];
      view = new View(parse(spec, s.provider === 'vegaLite' ? undefined : config, { ast: true }), { expr: expressionInterpreter, loader: nothing, renderer: s.renderMode === 'canvas' ? 'canvas' : 'svg', container: element.current, hover: true, logLevel: quiet });
      view.runAsync().catch(() => setProblem('This Deneb drawing could not be shown.'));
    } catch { setProblem('This Deneb drawing could not be read.'); }
    return () => view?.finalize();
  }, [data, area.width, area.height]);
  return problem ? <p className="message">{problem}</p> : <div className="fill" ref={element} role="img" aria-label={alt || 'Custom chart'} />;
}
