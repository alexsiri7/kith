import { describe, expect, it } from 'vitest';
import { toHtml } from './blocks.js';

describe('panel markup', () => {
  it('escapes every text, names included', () => {
    const html = toHtml([
      { kind: 'heading', text: '<b>Pip & "Moss"</b>' },
      { kind: 'items', look: 'mem', items: [{ title: "it's <i>" }] },
    ]);
    expect(html).toContain('&lt;b&gt;Pip &amp; &quot;Moss&quot;&lt;/b&gt;');
    expect(html).toContain('it&#39;s &lt;i&gt;');
    expect(html).not.toContain('<i>');
  });

  it('reads bars out as meters', () => {
    expect(toHtml([{ kind: 'bar', label: 'Hunger', value: 0.42 }])).toContain(
      'role="meter" aria-label="Hunger" aria-valuemin="0" aria-valuemax="100" aria-valuenow="42"',
    );
  });

  it('carries each button’s action, and its toggle and disabled state', () => {
    const html = toHtml([
      {
        kind: 'buttons',
        buttons: [
          {
            label: '60× speed',
            action: { kind: 'speed', times: 60 },
            pressed: true,
          },
          {
            label: '200',
            name: 'Buy an egg for 200 coins',
            action: { kind: 'buy', sku: 'egg' },
            disabled: true,
          },
        ],
      },
    ]);
    expect(html).toContain(
      '<button type="button" data-action="{&quot;kind&quot;:&quot;speed&quot;,&quot;times&quot;:60}" aria-pressed="true">60× speed</button>',
    );
    expect(html).toContain('aria-label="Buy an egg for 200 coins" disabled>');
  });
});
