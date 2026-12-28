import { Client, startLocal } from './api.js';
import { ResidentApp } from './resident.js';

await startLocal();
const app = await new ResidentApp({ client: new Client({ cookie: true }) }).start();
document.getElementById('app').replaceChildren(app.el);
