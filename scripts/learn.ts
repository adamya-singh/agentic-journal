import { learnCommand } from '../src/lib/learn/cli.ts';
const [command, ...args] = process.argv.slice(2);
try {
  const data = await learnCommand(command, args);
  console.log(JSON.stringify({ success: true, data }));
} catch (e) {
  console.log(JSON.stringify({ success: false, error: e instanceof Error ? e.message : 'Learn command failed.' }));
  process.exitCode = 1;
}
