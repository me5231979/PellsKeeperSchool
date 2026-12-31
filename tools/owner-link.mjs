// Makes the first way in: a setup link for the person who looks after the site, who then makes Laurie's from the page itself.
//   node tools/owner-link.mjs https://SITE
// Prints the link (keep it to yourself) and one line of SQL to run in the site's own database. Only a scrambled copy goes in.
import { createHash, randomBytes } from 'node:crypto';
const site = process.argv[2]?.replace(/\/$/, '');
if (!/^https?:\/\//.test(site || '')) { console.error('Say which site: node tools/owner-link.mjs https://SITE'); process.exit(1); }
const key = randomBytes(24).toString('base64url');
console.log(`${site}/coach?setup=${key}\n\ninsert into setups (id, h, role, name, until, made_at) values ('${randomBytes(9).toString('base64url')}', '${createHash('sha256').update(key).digest('base64url')}', 'owner', 'Owner', now() + interval '7 days', now());`);
