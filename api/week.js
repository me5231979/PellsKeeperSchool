import { handle, json } from './_lib/http.js';
import { publicWeek } from './_lib/core.js';

// The one list the site shows. The Sunday email is written from the same table.
export const GET = handle(async () => json(await publicWeek()));
