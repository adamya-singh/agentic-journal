import { leetcodeCommand } from '../src/lib/leetcode/cli.ts';
const [command, ...args] = process.argv.slice(2);
try {
  const data = await leetcodeCommand(command, args);
  console.log(JSON.stringify({ success: true, data }));
} catch (e) {
  console.log(JSON.stringify({ success: false, error: e instanceof Error ? e.message : 'LeetCode command failed.' }));
  process.exitCode = 1;
}
