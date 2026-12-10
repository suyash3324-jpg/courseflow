import { cpSync, mkdirSync } from 'node:fs';

mkdirSync('netlify-publish', { recursive: true });
cpSync('static', 'netlify-publish/static', { recursive: true });
