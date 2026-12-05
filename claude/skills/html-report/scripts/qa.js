// Runs inside the rendered report: qa.mjs evaluates it with Playwright.
// Checks the rules a screenshot misses and returns JSON:
// { ok, mode, viewport, scheme, slides, counts, findings: [{ check, where, detail }], warnings },
// listing at most MAX_PER_CHECK findings per check; counts has the totals.
// Warnings do not fail ok: they say what the checks could not measure faithfully.
(() => {
  const CONTENT_FLOOR_PX = 16;   // 12pt: body, table and card copy
  const CHROME_FLOOR_PX = 13.3;  // 10pt: footer strap, sources, captions, labels
  const MIN_FILL_ALPHA = 0.8;    // a brand color below this opacity reads as a faded tint
  const MAX_PER_CHECK = 12;
  const PLACEHOLDER = /\{\{[^}]*\}\}|lorem ipsum|\bTODO\b|\bTBD\b/i;
  const isDeck = document.querySelector('.slide') !== null;
  const CHROME = isDeck ? '.foot, .sources' : '.foot, .sources, .meta, .eyebrow, .pill, .tag, figcaption, button';
  const slides = [...document.querySelectorAll('.slide')];
  const findings = [];
  const counts = {};
  const warnings = [];

  const describe = (el) => {
    if (!(el instanceof Element)) return 'document';
    const slide = el.closest('.slide');
    const prefix = slide ? `slide ${slides.indexOf(slide) + 1} > ` : '';
    const classes = el.classList.length ? `.${[...el.classList].join('.')}` : '';
    const text = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return `${prefix}${el.tagName.toLowerCase()}${classes}${text ? ` "${text}"` : ''}`;
  };
  const add = (check, el, detail) => {
    counts[check] = (counts[check] ?? 0) + 1;
    if (counts[check] <= MAX_PER_CHECK) findings.push({ check, where: describe(el), detail });
  };
  const parseColor = (css) => {
    const nums = String(css).match(/-?[\d.]+/g)?.map(Number);
    if (!nums || nums.length < 3) return null;
    const scale = String(css).startsWith('color(') ? 255 : 1;
    return [nums[0] * scale, nums[1] * scale, nums[2] * scale, nums[3] ?? 1];
  };
  const probe = document.createElement('i');
  document.body.append(probe);
  const literalColor = (value) => {
    probe.style.color = '';
    probe.style.color = value.trim();
    return probe.style.color && !value.includes('var(') ? parseColor(getComputedStyle(probe).color) : null;
  };

  // The palette is every color literal a custom property declares, in any theme block.
  const palette = [];
  const collect = (rules) => {
    for (const rule of rules) {
      if (rule.cssRules) collect(rule.cssRules);
      if (!rule.style) continue;
      for (const name of rule.style) {
        const color = name.startsWith('--') ? literalColor(rule.style.getPropertyValue(name)) : null;
        if (color && color[3] > 0) palette.push(color);
      }
    }
  };
  for (const sheet of document.styleSheets) {
    try { collect(sheet.cssRules); } catch { add('external', document, `stylesheet ${sheet.href} is not readable`); }
  }
  const inPalette = ([r, g, b]) => palette.some(([pr, pg, pb]) => Math.abs(pr - r) <= 1 && Math.abs(pg - g) <= 1 && Math.abs(pb - b) <= 1);
  const checkFill = (el, css, label) => {
    const fill = parseColor(css);
    if (!fill || fill[3] === 0) return;
    if (fill[3] < MIN_FILL_ALPHA) add('palette', el, `${label} ${css} is translucent and reads as a tint`);
    else if (!inPalette(fill)) add('palette', el, `${label} ${css} is not a theme token`);
  };

  const luminance = (rgb) => {
    const [r, g, b] = rgb.slice(0, 3).map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  // SVG text sits on the shapes drawn before it, not on its DOM ancestors.
  const shapeBehind = (el) => {
    const box = el.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    let fill = null;
    for (const shape of el.ownerSVGElement.querySelectorAll('rect, circle, ellipse, path, polygon')) {
      if (!(shape.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
      const rect = shape.getBoundingClientRect();
      const shapeFill = parseColor(getComputedStyle(shape).fill);
      if (shapeFill && shapeFill[3] >= 0.5 && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) fill = shapeFill;
    }
    return fill;
  };
  const backdrop = (el) => {
    const behind = el instanceof SVGElement && el.ownerSVGElement ? shapeBehind(el) : null;
    if (behind) return behind;
    for (let node = el; node instanceof Element; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.backgroundImage !== 'none') return null;
      const bg = parseColor(style.backgroundColor);
      if (bg && bg[3] >= 0.5) return bg;
    }
    return [255, 255, 255, 1];
  };

  const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  for (const el of document.querySelectorAll('body *')) {
    if (el === probe || el.closest('script, style') || !visible(el)) continue;
    const style = getComputedStyle(el);
    checkFill(el, style.backgroundColor, 'fill');
    for (const pseudo of ['::before', '::after']) {
      const pseudoStyle = getComputedStyle(el, pseudo);
      if (pseudoStyle.content !== 'none') checkFill(el, pseudoStyle.backgroundColor, `${pseudo} fill`);
    }
    if (el instanceof SVGGeometryElement && style.fill !== 'none') checkFill(el, style.fill, 'svg fill');

    const clips = /hidden|clip/.test(style.overflowX + style.overflowY);
    if (clips && !el.classList.contains('frame') && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)) {
      add('overflow', el, `content ${el.scrollWidth}x${el.scrollHeight} is clipped by a ${el.clientWidth}x${el.clientHeight} box`);
    }

    const ownText = [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
    if (!ownText) continue;
    const size = parseFloat(style.fontSize);
    const floor = el.closest(CHROME) ? CHROME_FLOOR_PX : CONTENT_FLOOR_PX;
    if (size < floor) add('font-size', el, `${size}px is under the ${floor}px floor`);
    const fgCss = el instanceof SVGElement ? style.fill : style.color;
    const fg = parseColor(fgCss);
    const bg = backdrop(el);
    if (fg && bg) {
      const needed = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5;
      const actual = contrast(fg, bg);
      if (actual < needed) add('contrast', el, `${actual.toFixed(2)}:1 is under ${needed}:1 (${fgCss} on rgb(${bg.slice(0, 3).join(', ')}))`);
    }
  }

  const GENERIC_FAMILY = /^(serif|sans-serif|monospace|system-ui|ui-serif|ui-sans-serif|ui-monospace|-apple-system)$/;
  const installed = (family) => {
    const context = document.createElement('canvas').getContext('2d');
    return ['monospace', 'serif'].some((fallback) => {
      context.font = `72px ${fallback}`;
      const baseline = context.measureText('mmmmmmmmmlli1WQ@').width;
      context.font = `72px "${family}", ${fallback}`;
      return context.measureText('mmmmmmmmmlli1WQ@').width !== baseline;
    });
  };
  for (const el of [document.body, document.querySelector('h1, h2')].filter(Boolean)) {
    const family = getComputedStyle(el).fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, '');
    if (!GENERIC_FAMILY.test(family) && !installed(family)) {
      warnings.push(`"${family}" (${el.tagName.toLowerCase()}) is not installed here: sizes and fit were measured with a fallback font`);
    }
  }

  if (document.documentElement.scrollWidth > innerWidth + 1) {
    add('page-scroll', document, `page is ${document.documentElement.scrollWidth}px wide in a ${innerWidth}px window`);
  }
  if (!document.title.trim() || PLACEHOLDER.test(document.title)) add('placeholder', document, `title "${document.title}"`);
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.parentElement.closest('script, style') && PLACEHOLDER.test(node.textContent)) add('placeholder', node.parentElement, node.textContent.trim().slice(0, 60));
  }
  for (const el of document.querySelectorAll('body *')) {
    for (const attr of el.attributes) if (PLACEHOLDER.test(attr.value)) add('placeholder', el, `${attr.name}="${attr.value}"`);
  }
  for (const el of document.querySelectorAll('script[src], link[rel~="stylesheet"][href], img[src^="http"], iframe')) {
    add('external', el, 'loads from outside the file; inline it');
  }
  for (const img of document.querySelectorAll('img:not([alt])')) add('alt', img, 'image has no alt text');

  probe.remove();
  return JSON.stringify({
    ok: findings.length === 0,
    mode: isDeck ? 'deck' : 'doc',
    viewport: `${innerWidth}x${innerHeight}`,
    scheme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    slides: slides.length,
    counts,
    findings,
    warnings,
  }, null, 1);
})();
