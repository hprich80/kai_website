// Adds demo fields, products and an About page to a Shopify DEV store.
// Usage: node scripts/seed-demo.mjs your-store.myshopify.com
// Safe to re-run: products are matched by handle and updated.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const store = process.argv[2];
if (!store?.includes('-dev')) throw new Error('Pass a dev store address (must contain "-dev").');

const queries = Object.fromEntries(
  readFileSync(new URL('./seed-demo.graphql', import.meta.url), 'utf8')
    .split(/^# --- /m).slice(1)
    .map((part) => [part.slice(0, part.indexOf('\n')).trim(), part.slice(part.indexOf('\n') + 1)]),
);

function run(name, variables = {}) {
  const args = ['store', 'execute', '--store', store, '--query', queries[name], '--variables', JSON.stringify(variables), '--json'];
  if (queries[name].trim().startsWith('mutation')) args.push('--allow-mutations');
  const out = JSON.parse(execFileSync('shopify', args, { encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit'] }));
  const data = out.data ?? out;
  const errors = Object.values(data).flatMap((v) => v?.userErrors ?? []).filter((e) => e.code !== 'TAKEN');
  if (errors.length) throw new Error(`${name}: ${JSON.stringify(errors)}`);
  return data;
}

const choices = (list) => [{ name: 'choices', value: JSON.stringify(list) }];
const fields = [
  ['availability', 'Availability', 'single_line_text_field', choices(['For sale', 'Enquire', 'Not for sale'])],
  ['series', 'Series', 'single_line_text_field', []],
  ['release_date', 'Release date', 'date', []],
  ['grid_size', 'Size on grid', 'single_line_text_field', choices(['Auto', 'Small', 'Medium', 'Large'])],
];
for (const [key, name, type, validations] of fields) {
  run('CreateField', { definition: { namespace: 'custom', key, name, type, validations, ownerType: 'PRODUCT', pin: true } });
}

const setup = run('Setup');
const locationId = setup.locations.nodes[0].id;
const publicationId = setup.publications.nodes.find((p) => p.catalog?.title === 'Online Store' || p.name === 'Online Store')?.id;
if (!publicationId) throw new Error('Online Store sales channel not found.');

const cdn = 'https://cdn.shopify.com/s/files/1/0755/3846/4984/files/';
const ridley = { series: 'Ridley Road Outdoor Cinema', date: '2026-02-03' };
const shrine = { series: 'Shrine of the Tellurists', date: '2025-06-04' };
const print = '<p>Print on 165gsm matt paper. Arrives unframed in a post tube.</p>';
const sizes = [['A4', '80.00'], ['A3', '120.00']];
const products = [
  { ...ridley, title: 'Ridley Road Outdoor Cinema - Isometric', price: '60.00', files: ['ISOsquare.jpg'], text: `<p>Isometric drawing, pen and pencil on yellow trace paper.</p>${print}` },
  { ...ridley, title: 'Ridley Road Outdoor Cinema - Section A', price: '60.00', files: ['IT_fe7a564e-4e9f-4bf3-90e5-56de718965d4.jpg'], text: `<p>Section drawing, pen, pencil and crayon on yellow trace paper.</p>${print}` },
  { ...ridley, title: 'Ridley Road Outdoor Cinema - Section B', price: '60.00', files: ['withoutelevationSQUARE.jpg'], text: `<p>Section drawing, pen, pencil and crayon on yellow trace paper.</p>${print}` },
  { series: 'Copper Reef', date: '2025-06-08', title: 'Copper Reef', availability: 'Enquire', price: '400.00', files: ['Middle.png', 'Right_02.png'], text: '<p>Wall-mounted copper sculpture on walnut, from an ongoing project using centrifugal casting.</p><p>300mm x 300mm x 150mm.</p>' },
  { ...shrine, title: 'Shrine of the Tellurists - Isometric', availability: 'Not for sale', price: '0.00', files: ['WhatsApp_Image_2026-10-15_at_18.27.43.jpg', 'ShrineoftheTelluristsisometric02.png'], text: '<p>Isometric drawing, pen and pencil on yellow trace paper. 850mm x 750mm.</p><p>Exhibited at the 2025 Royal Academy Summer Show.</p>' },
  { ...shrine, title: 'Shrine of the Tellurists - Section A', sizes, files: ['SectionA02_66d39b1e-31b3-4449-97e7-0dcc6502c419.png'], text: `<p>Section drawing, pen and pencil on yellow trace paper.</p>${print}` },
  { ...shrine, title: 'Shrine of the Tellurists - Section B', sizes, files: ['SectionB02.png'], text: `<p>Section drawing, pen and pencil on yellow trace paper.</p>${print}` },
  { ...shrine, title: 'Shrine of the Tellurists - Section C', sizes, files: ['sectionC_13b25524-efe7-4d92-a47d-8ca5fa549d52.png'], text: `<p>Section drawing, pen and pencil on yellow trace paper.</p>${print}` },
];

for (const p of products) {
  const availability = p.availability ?? 'For sale';
  const option = p.sizes ? 'Size' : 'Title';
  const variants = p.sizes ?? [['Default Title', p.price]];
  const handle = p.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const { productSet } = run('SetProduct', {
    identifier: { handle },
    input: {
      title: p.title,
      handle,
      descriptionHtml: p.text,
      vendor: 'Kai McKim',
      status: 'ACTIVE',
      files: p.files.map((file) => ({ originalSource: cdn + file, contentType: 'IMAGE', alt: p.title })),
      productOptions: [{ name: option, values: variants.map(([name]) => ({ name })) }],
      variants: variants.map(([name, price]) => ({
        optionValues: [{ optionName: option, name }],
        price,
        inventoryPolicy: 'DENY',
        inventoryItem: { tracked: true },
        inventoryQuantities: [{ locationId, name: 'available', quantity: availability === 'For sale' ? (p.sizes ? 10 : 1) : 0 }],
      })),
      metafields: [
        ['availability', availability, 'single_line_text_field'],
        ['series', p.series, 'single_line_text_field'],
        ['release_date', p.date, 'date'],
      ].map(([key, value, type]) => ({ namespace: 'custom', key, value, type })),
    },
  });
  run('Publish', { id: productSet.product.id, input: [{ publicationId }] });
  console.log('✓', p.title);
}

run('CreatePage', {
  page: {
    title: 'About',
    handle: 'about',
    templateSuffix: 'about',
    isPublished: true,
    body: '<p>Designer, artist, and builder, Kai McKim combines architectural rigor with a distinctly DIY approach. Trained in cabinetmaking at Rycote Wood and architecture at The Bartlett (UCL), his work spans sculpture, design, drawing, and spatial practice - guided by a tinkerer’s spirit and deep reverence for process and material.</p>',
  },
});
console.log('✓ About page\nDone.');
