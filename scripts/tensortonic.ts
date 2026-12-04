import { practiceCommand } from '../src/lib/practice/cli.ts';
import { TENSORTONIC } from '../src/lib/tensortonic/track.ts';
const [command, ...args] = process.argv.slice(2);
try {
  const data = await practiceCommand(TENSORTONIC, command, args);
  console.log(JSON.stringify({ success: true, data }));
} catch (e) {
  console.log(JSON.stringify({ success: false, error: e instanceof Error ? e.message : 'TensorTonic command failed.' }));
  process.exitCode = 1;
}
