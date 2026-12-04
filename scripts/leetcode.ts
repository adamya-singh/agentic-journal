import { LEETCODE } from '../src/lib/leetcode/track.ts';
import { practiceCommand } from '../src/lib/practice/cli.ts';
const [command, ...args] = process.argv.slice(2);
try {
  const data = await practiceCommand(LEETCODE, command, args);
  console.log(JSON.stringify({ success: true, data }));
} catch (e) {
  console.log(JSON.stringify({ success: false, error: e instanceof Error ? e.message : 'LeetCode command failed.' }));
  process.exitCode = 1;
}
