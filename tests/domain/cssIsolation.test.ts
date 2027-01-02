import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { transformSphCss } from '../../scripts/scopeCssPlugin';

describe('CSS isolation (no global Tailwind Preflight leak & unlayered SiYuan host resilience)', () => {
  it('omits Tailwind preflight import in src/styles/index.css so SiYuan host UI is untouched', () => {
    const cssPath = path.resolve(__dirname, '../../src/styles/index.css');
    const content = fs.readFileSync(cssPath, 'utf8');
    expect(content).toContain('@layer theme, base, components, utilities;');
    expect(content).not.toMatch(/@import\s+["']tailwindcss["']\s*;/);
    expect(content).toContain('tailwindcss/theme.css');
    expect(content).toContain('tailwindcss/utilities.css');
    expect(content).not.toContain('tailwindcss/preflight.css');
    expect(content).toContain('svg.lucide');
  });

  it('defines narrow-screen Bento ordering rules matching Spec section 5.2', () => {
    const cssPath = path.resolve(__dirname, '../../src/styles/index.css');
    const content = fs.readFileSync(cssPath, 'utf8');
    expect(content).toContain('display: contents');
    expect(content).toContain('.sph-order-today');
    expect(content).toContain('.sph-order-habits');
    expect(content).toContain('.sph-order-tasks');
    expect(content).toContain('.sph-order-calendar');
    expect(content).not.toContain('.sph-order-recent');
  });

  it('unwraps @layer blocks in canonical order and scopes all selectors under .sph-root', () => {
    const sample = `
      @layer theme, base, components, utilities;
      @layer theme { :root, :host { --spacing: 0.25rem; } }
      @layer base { .sph-root p { margin: 0; } }
      @layer components { .sph-notes-split { display: grid; } }
      @layer utilities { .flex { display: flex; } .mt-2 { margin-top: 0.5rem; } @media (min-width: 40rem) { .sm\\:px-10 { padding-inline: 2.5rem; } } }
      @keyframes spin { to { transform: rotate(360deg); } }
      @property --tw-translate-x { syntax: "*"; inherits: false; }
    `;
    const out = transformSphCss(sample);
    expect(out).not.toContain('@layer');
    expect(out).not.toContain(':root');
    expect(out).toContain('.sph-root { --spacing: 0.25rem; }');
    expect(out).toContain('.sph-root .sph-notes-split');
    expect(out).toContain('.sph-root .flex');
    expect(out).toContain('.sph-root .mt-2');
    expect(out).toContain('.sph-root .sm\\:px-10');
    expect(out).toContain('@keyframes spin');
    expect(out).toContain('@property --tw-translate-x');
    // Utilities must come AFTER base & components so `.sph-root .mt-2` beats `.sph-root p`
    expect(out.indexOf('.sph-root p')).toBeLessThan(out.indexOf('.sph-root .sph-notes-split'));
    expect(out.indexOf('.sph-root .sph-notes-split')).toBeLessThan(out.indexOf('.sph-root .flex'));
  });

  it('keeps sticky nav bar z-index strictly below SiYuan menus and toolbars', () => {
    const cssPath = path.resolve(__dirname, '../../src/styles/index.css');
    const content = fs.readFileSync(cssPath, 'utf8');
    const match = content.match(/\.sph-nav-bar\s*\{[^}]*z-index:\s*(\d+)/);
    expect(match).not.toBeNull();
    expect(Number(match?.[1])).toBeLessThanOrEqual(5);
  });

  it('excludes embedded native .sph-protyle-host subtrees from plugin base CSS resets with zero-specificity :where()', () => {
    const cssPath = path.resolve(__dirname, '../../src/styles/index.css');
    const content = fs.readFileSync(cssPath, 'utf8');
    expect(content).toContain('.sph-root :where(*:not(.sph-protyle-host):not(.sph-protyle-host *))');
    expect(content).toContain('.sph-root :where(button):where(:not(.sph-protyle-host *))');
    expect(content).toContain('.sph-root :where(img, svg):where(:not(.sph-protyle-host *))');
    expect(content).toContain('.sph-protyle-host');

    // Guard against specificity inflation: bare `button:not(.sph-protyle-host *)` has specificity (0,2,1),
    // which would override `.sph-root .px-3` / `.sph-root .sph-nav-tab` (0,2,0) and collapse button padding to 0!
    expect(content).not.toMatch(/\.sph-root\s+(?:\*|button|h1|h2|h3|p|input|select|img|svg)[^;\n]*:not\(\.sph-protyle-host/);

    const transformed = transformSphCss(content);
    expect(transformed).toContain(':where(button):where(:not(.sph-protyle-host *))');
  });

  it('scopes rules inside @container queries and ships fluid .sph-shell container layout', () => {
    const cssPath = path.resolve(__dirname, '../../src/styles/index.css');
    const content = fs.readFileSync(cssPath, 'utf8');
    expect(content).toContain('.sph-shell');
    expect(content).toContain('container-type: inline-size');
    expect(content).toContain('@container sph-main');

    const sample = `
      @layer components {
        .sph-bento-grid { display: grid; }
        @container sph-main (max-width: 900px) {
          .sph-bento-grid { grid-template-columns: minmax(0, 1fr); }
        }
      }
    `;
    const out = transformSphCss(sample);
    expect(out).not.toContain('@layer');
    expect(out).toContain('@container sph-main (max-width: 900px)');
    expect(out).toContain('.sph-root .sph-bento-grid');
  });

  it('uses solid reading surfaces for modals/popovers, standalone .sph-btn-primary layout, and non-pill textarea/date inputs', () => {
    const cssPath = path.resolve(__dirname, '../../src/styles/index.css');
    const content = fs.readFileSync(cssPath, 'utf8');

    // Modals must use opaque --sph-surface-modal instead of translucent --sph-glass-bg-strong
    const modalBlock = content.match(/\.sph-modal\s*\{[^}]*\}/)?.[0] ?? '';
    expect(modalBlock).toContain('var(--sph-surface-modal)');
    expect(modalBlock).not.toContain('var(--sph-glass-bg-strong)');

    // .sph-btn-primary must be self-contained (padding, border-radius, display)
    const primaryBlock = content.match(/\.sph-btn-primary\s*\{[^}]*\}/)?.[0] ?? '';
    expect(primaryBlock).toContain('display: inline-flex');
    expect(primaryBlock).toContain('border-radius: 9999px');
    expect(primaryBlock).toContain('padding:');

    // textarea base reset & non-pill radius override
    expect(content).toContain('.sph-root :where(input, select, textarea):where(:not(.sph-protyle-host *))');
    expect(content).toMatch(/textarea\.sph-input\s*\{[^}]*border-radius:\s*16px/);
    expect(content).toMatch(/input\[type="date"\]\.sph-input\s*\{[^}]*border-radius:\s*12px/);

    // Gallery reduced-motion & forced-colors coverage
    expect(content).toContain('.sph-gallery-skel');
    expect(content).toContain('animation: none !important');
    expect(content).toContain('.sph-lightbox-info');
  });

  it('preserves px unit on @property <length> initial-value 0 through transformSphCss', () => {
    const sample = `
      @property --sph-nav-fade-start {
        syntax: "<length>";
        inherits: false;
        initial-value: 0;
      }
      @property --sph-angle {
        syntax: "<angle>";
        inherits: false;
        initial-value: 0;
      }
    `;
    const out = transformSphCss(sample);
    expect(out).toMatch(/@property --sph-nav-fade-start\s*\{[^}]*initial-value:\s*0px/);
    expect(out).toMatch(/@property --sph-angle\s*\{[^}]*initial-value:\s*0(?:\s|;|\})/);
  });

  it('confines overlays inside .sph-root, uses opaque lightbox backdrop, and avoids translateY hover bounce', () => {
    const cssPath = path.resolve(__dirname, '../../src/styles/index.css');
    const css = fs.readFileSync(cssPath, 'utf8');
    const themesPath = path.resolve(__dirname, '../../src/domain/themes.ts');
    const themes = fs.readFileSync(themesPath, 'utf8');

    expect(css).toMatch(/\.sph-root\s*\{[^}]*isolation:\s*isolate;/);
    expect(css).toMatch(/\.sph-lightbox\s*\{[^}]*position:\s*absolute;/);
    expect(css).toMatch(/\.sph-gallery-context\s*\{[^}]*position:\s*absolute;/);
    expect(css).toMatch(/\.sph-gallery-drop-overlay\s*\{[^}]*position:\s*absolute;/);
    expect(css).toMatch(/\.sph-gallery-toast-stack\s*\{[^}]*position:\s*absolute;/);
    expect(css).toMatch(/\.sph-lightbox-nav\s*\{[^}]*margin-top:\s*-21px;/);
    expect(css).not.toMatch(/\.sph-lightbox-nav\s*\{[^}]*translateY\(-50%\)/);
    expect(themes).toContain("'--sph-surface-lightbox': c.canvas,");
  });

  it('defines two-pane independent scroll rules for Notes and Gallery with narrow-pane fallback', () => {
    const cssPath = path.resolve(__dirname, '../../src/styles/index.css');
    const css = fs.readFileSync(cssPath, 'utf8');

    expect(css).toContain('.sph-scroll-stage-panes');
    expect(css).toContain('.sph-notes-feed');
    expect(css).toContain('.sph-gallery-feed');
    expect(css).toContain('.sph-feed-shell');
    expect(css).toContain('.sph-feed-edge-blur');
    expect(css).toContain('@container sph-root (max-width: 960px)');
    expect(css).toMatch(/\.sph-root\s*\{[^}]*isolation:\s*isolate;/);
  });
});
