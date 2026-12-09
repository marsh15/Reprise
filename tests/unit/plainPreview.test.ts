import { expect, it } from 'vitest';
import { plainPreview } from '../../src/client/plainPreview';

it('removes Markdown syntax and citation markers from sidebar previews', () => {
  expect(plainPreview('This is a **mocked** streaming answer.')).toBe('This is a mocked streaming answer.');
  expect(plainPreview('## Pricing\n- HubSpot: USD $20 per seat [1]\n- Zoho: USD $14 [2, 3]')).toBe('Pricing HubSpot: USD $20 per seat Zoho: USD $14');
  expect(plainPreview('See [the docs](https://example.com/a) and `npm ci`.')).toBe('See the docs and npm ci.');
  expect(plainPreview('| Tool | Price |\n| --- | --- |\n| A | $5 |')).toBe('Tool Price A $5');
  expect(plainPreview('snake_case_name and 2 * 3 stay')).toBe('snake_case_name and 2 * 3 stay');
  expect(plainPreview('Cut off mid-link [docs](https://exa')).toBe('Cut off mid-link docs');
});
