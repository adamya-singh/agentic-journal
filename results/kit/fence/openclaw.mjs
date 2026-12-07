#!/usr/bin/node
// The test Journal's OpenClaw: it records the call into sent.jsonl ($RESULTS_SENT) and fails. The Journal runs it as
// `node openclaw.mjs <args>` and as a program.
import { appendFileSync } from 'node:fs';

appendFileSync(process.env.RESULTS_SENT, JSON.stringify({ by: 'journal', via: 'openclaw', args: process.argv.slice(2) }) + '\n');
console.error('openclaw: not available to the test Journal');
process.exit(1);
