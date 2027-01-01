'use client';
import { Component, useMemo } from 'react';
import { alpha, resource } from './style.js';
import { Visual } from './Visual.jsx';

// A visual that cannot be drawn says so in its own place; the rest of the page stays.
class Guard extends Component {
  state = {};
  static getDerivedStateFromError = () => ({ failed: true });
  render() {
    const { v, children } = this.props;
    return this.state.failed ? <div className="visual unsupported" role="alert" style={{ left: v.x, top: v.y, width: v.width, height: v.height, zIndex: v.layer }}><span>This visual could not be drawn</span></div> : children;
  }
}

// Not in view: hidden by itself or with its group, by the report or by a bookmark.
export const isGone = (page, hidden, v) => { for (let x = v; x; x = page.visuals.find(p => p.id === x.parent)) if (hidden[`${page.id}/${x.id}`] ?? x.hidden) return true; return false; };

// One report page at its own size. Used for the open page and for tooltips.
export function Page({ page, scale, ui, hidden }) {
  // Keyboard and screen-reader order follow the report's tab order; stacking follows z.
  const visuals = useMemo(() => {
    const byId = new Map(page.visuals.map(v => [v.id, v])), chainOf = v => { const chain = []; for (let p = byId.get(v.parent); p; p = byId.get(p.parent)) chain.push(p); return chain; };
    // A group is one layer of its parent, and its members stack inside it.
    const levels = v => [...chainOf(v).reverse(), v].map(x => x.z), order = (a, b) => { const [x, y] = [levels(a), levels(b)]; for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? -1) !== (y[i] ?? -1)) return (x[i] ?? -1) - (y[i] ?? -1); return 0; };
    const layer = new Map([...page.visuals].sort(order).map((v, i) => [v.id, i + 1]));
    return [...page.visuals].sort((a, b) => a.tab - b.tab).map(v => { const chain = chainOf(v); return { ...v, layer: layer.get(v.id), x: chain.reduce((s, p) => s + p.x, v.x), y: chain.reduce((s, p) => s + p.y, v.y) }; });
  }, [page]);
  const wall = page.image && resource(ui.report, page.image.url);
  return (
    <div className="page" style={{ width: page.width, height: page.height, backgroundColor: page.background, transform: `scale(${scale})`, ...(!ui.theme.classic && { '--page-ink': ui.theme.foreground, '--page-soft': ui.theme.soft }), // measured: under an older base theme these texts keep fixed colours
      ...(wall && { backgroundImage: `url("${wall}")`, backgroundRepeat: 'no-repeat', backgroundPosition: page.image.scaling === 'Normal' ? '0 0' : 'center', backgroundSize: { Fill: '100% 100%', Fit: 'contain' }[page.image.scaling] ?? 'auto' }) }}>
      {visuals.filter(v => !isGone(page, hidden, v)).map(v => v.type === 'group'
        ? v.background && <div key={v.id} className="visual still" style={{ left: v.x, top: v.y, width: v.width, height: v.height, zIndex: v.layer, background: alpha(v.background, v.transparency) }} />
        : <Guard key={v.id} v={v}><Visual v={v} ui={ui} /></Guard>)}
    </div>);
}
