import fs from 'node:fs';
import path from 'node:path';
import { cookies } from 'next/headers';
import { brand } from '../server/store.mjs';
import { BrandProvider } from './Chrome.jsx';
import './globals.css';

export async function generateMetadata() {
  await cookies(); // read the settings on every request, not once during the build
  const { name, logo, color } = brand();
  const drawn = () => fs.readFileSync(path.join(process.cwd(), 'public', 'icon.svg'), 'utf8').replace('fill="#0d4a3a"', `style="fill:oklch(from ${color} min(l, .5) calc(c * min(l, .5) / max(l, .01)) h)"`);
  return { title: name, icons: { icon: logo ?? (color ? `data:image/svg+xml,${encodeURIComponent(drawn())}` : '/icon.svg') } };
}

export default async function Layout({ children }) {
  const saved = await cookies(), theme = saved.get('theme')?.value, { color } = brand();
  return <html lang="en" data-theme={['light', 'dark'].includes(theme) ? theme : 'system'} data-view={saved.get('view')?.value === 'list' ? 'list' : 'stamps'} style={color ? { '--theme': color } : undefined}><body><BrandProvider brand={brand()}>{children}</BrandProvider></body></html>;
}
